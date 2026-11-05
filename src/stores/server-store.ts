/**
 * The browser half of the server-side store.
 *
 * The server owns the decisions; `localStorage` is kept as the synchronous
 * read path the existing UI was written against. On startup this module loads
 * the server copy, rewrites the local keys to match, and from then on mirrors
 * each change back as small per-record ops. If the backend is unavailable
 * (no Python, an older install) every call is a no-op and the plugin behaves
 * exactly as it did before the store existed.
 *
 * See doc/schema.md for the table layout and the operation names.
 */
import { runPluginOp } from "../api/plugin-op";
import {
  type IgnoreRecord,
  resetIgnoreMemo,
  setIgnoreSyncHandler,
} from "./ignore";

const IGNORE_KEY = "SDR:dp:ignore.v1";
const FOLLOW_KEY = "SDR:dp:follow.v1";
const READ_KEY = "SDR:dp:read.v1";
const PREFS_KEY = "SDR:dp:prefs";
const IMPORT_KEY = "SDR:dp:import.v1";
const NOTIFY_KEY = "SDR:dp:notify";

/** A slow backend must not hold the tab hostage. */
const LOAD_TIMEOUT_MS = 5000;
/** Coalesce bursts (a "mark all read" is dozens of ops) into one call. */
const FLUSH_DELAY_MS = 50;

interface IgnoreRow {
  endpoint: string;
  id: string;
  snapshot: string;
  created_at: number;
}

interface FollowRow {
  endpoint: string;
  id: string;
  meta: string;
  created_at: number;
}

interface StoreLoad {
  version?: number;
  ignore_scenes?: IgnoreRow[];
  ignore_performers?: IgnoreRow[];
  followed?: FollowRow[];
  read_marks?: Record<string, number>;
  prefs?: Record<string, string>;
  app_state?: Record<string, string>;
}

type StoreOp = Record<string, unknown>;

export interface FollowEntry {
  stashId: string;
  endpoint?: string;
  name?: string;
  image?: string | null;
  localId?: string | null;
  addedAt?: number;
}

type Status = "unknown" | "ready" | "unavailable";

let status: Status = "unknown";
let readyPromise: Promise<void> | null = null;
const queue: StoreOp[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** `kind:endpoint:id` → snapshot JSON, for diffing the ignore record. */
let syncedIgnore = new Map<string, string>();

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or a blocked site data store: the server copy still exists.
  }
}

function writeRaw(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // As above.
  }
}

function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // As above.
  }
}

function splitKey(key: string): { endpoint: string; id: string } {
  const at = key.lastIndexOf(":");
  if (at <= 0) return { endpoint: "", id: key };
  return { endpoint: key.slice(0, at), id: key.slice(at + 1) };
}

function lower(value: unknown): string {
  return String(value ?? "").toLowerCase();
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("store load timed out")),
      ms
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function markUnavailable(error: unknown): void {
  if (status !== "unavailable") {
    const message = (error as Error)?.message || String(error);
    console.info(
      `[SDR] server store unavailable, using localStorage: ${message}`
    );
  }
  status = "unavailable";
}

/**
 * Resolves when the server copy has been applied (or found unreachable).
 * Callers that read decisions should await it once at startup.
 */
export function whenStoreReady(): Promise<void> {
  if (!readyPromise) readyPromise = hydrate();
  return readyPromise;
}

async function hydrate(): Promise<void> {
  let data: StoreLoad;
  try {
    data = await withTimeout(
      runPluginOp<StoreLoad>({ mode: "store", op: "load" }),
      LOAD_TIMEOUT_MS
    );
  } catch (error) {
    markUnavailable(error);
    return;
  }

  status = "ready";
  try {
    if (looksEmpty(data)) {
      await uploadLocal();
    } else {
      applyServer(data);
    }
  } catch (error) {
    console.warn("[SDR] store hydrate failed:", error);
  }
  // Ops queued while the load was in flight re-apply the user's newest edits
  // on top of whatever the server had.
  await flush();
}

function looksEmpty(data: StoreLoad): boolean {
  return (
    (data.ignore_scenes?.length ?? 0) === 0 &&
    (data.ignore_performers?.length ?? 0) === 0 &&
    (data.followed?.length ?? 0) === 0 &&
    Object.keys(data.read_marks ?? {}).length === 0 &&
    Object.keys(data.prefs ?? {}).length === 0
  );
}

function parseSnapshot(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Server is the truth once it has anything in it. */
function applyServer(data: StoreLoad): void {
  const scenes: Record<string, unknown> = {};
  const performers: Record<string, unknown> = {};
  syncedIgnore = new Map();

  for (const row of data.ignore_scenes ?? []) {
    scenes[`${row.endpoint}:${row.id}`] = parseSnapshot(row.snapshot);
    syncedIgnore.set(`s:${row.endpoint}:${row.id}`, row.snapshot);
  }
  for (const row of data.ignore_performers ?? []) {
    performers[`${row.endpoint}:${row.id}`] = parseSnapshot(row.snapshot);
    syncedIgnore.set(`p:${row.endpoint}:${row.id}`, row.snapshot);
  }
  const localIgnore = readJson<{ trimmed?: number }>(IGNORE_KEY);
  writeJson(IGNORE_KEY, {
    scenes,
    performers,
    trimmed: localIgnore?.trimmed ?? 0,
  });
  resetIgnoreMemo();

  const followed: Record<string, unknown> = {};
  for (const row of data.followed ?? []) {
    const meta = (parseSnapshot(row.meta) ?? {}) as Record<string, unknown>;
    followed[row.id] = {
      ...meta,
      stashId: row.id,
      endpoint: meta.endpoint ?? row.endpoint,
    };
  }
  writeJson(FOLLOW_KEY, { performers: followed });

  writeJson(READ_KEY, { marks: data.read_marks ?? {} });

  const prefs = data.prefs ?? {};
  if (typeof prefs.discover === "string") {
    writeRaw(PREFS_KEY, prefs.discover);
  } else {
    removeKey(PREFS_KEY);
  }
  if (typeof prefs.import === "string") {
    writeRaw(IMPORT_KEY, prefs.import);
  } else {
    removeKey(IMPORT_KEY);
  }
  if (typeof prefs.notify === "string") {
    writeRaw(NOTIFY_KEY, prefs.notify);
  } else {
    removeKey(NOTIFY_KEY);
  }
}

/** First run after the upgrade: local data becomes the server copy. */
async function uploadLocal(): Promise<void> {
  const ops: StoreOp[] = [];

  const ignore = readJson<{
    scenes?: Record<string, unknown>;
    performers?: Record<string, unknown>;
  }>(IGNORE_KEY);
  for (const [key, snapshot] of Object.entries(ignore?.scenes ?? {})) {
    const { endpoint, id } = splitKey(key);
    const json = JSON.stringify(snapshot);
    syncedIgnore.set(`s:${key}`, json);
    ops.push({
      op: "ignore_scene.set",
      endpoint,
      id,
      snapshot: json,
      created_at: (snapshot as { at?: number })?.at,
    });
  }
  for (const [key, snapshot] of Object.entries(ignore?.performers ?? {})) {
    const { endpoint, id } = splitKey(key);
    const json = JSON.stringify(snapshot);
    syncedIgnore.set(`p:${key}`, json);
    ops.push({
      op: "ignore_performer.set",
      endpoint,
      id,
      snapshot: json,
      created_at: (snapshot as { at?: number })?.at,
    });
  }

  const follow = readJson<{ performers?: Record<string, FollowEntry> }>(
    FOLLOW_KEY
  );
  for (const entry of Object.values(follow?.performers ?? {})) {
    ops.push(followSetOp(entry));
  }

  const read = readJson<{ marks?: Record<string, number> }>(READ_KEY);
  for (const [key, at] of Object.entries(read?.marks ?? {})) {
    ops.push({ op: "read.set", key, at });
  }

  const prefs = localStorage.getItem(PREFS_KEY);
  if (prefs) ops.push({ op: "pref.set", key: "discover", value: prefs });
  const importPrefs = localStorage.getItem(IMPORT_KEY);
  if (importPrefs) {
    ops.push({ op: "pref.set", key: "import", value: importPrefs });
  }
  const notify = localStorage.getItem(NOTIFY_KEY);
  if (notify) ops.push({ op: "pref.set", key: "notify", value: notify });

  if (ops.length) {
    queue.push(...ops);
    await flush();
  }
}

function submit(ops: StoreOp[]): void {
  if (!ops.length || status === "unavailable") return;
  queue.push(...ops);
  if (flushTimer === null) {
    flushTimer = setTimeout(() => {
      void flush();
    }, FLUSH_DELAY_MS);
  }
}

async function flush(): Promise<void> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (status === "unavailable" || queue.length === 0) return;

  const ops = queue.splice(0, queue.length);
  try {
    const result = await runPluginOp<{ applied?: number; errors?: string[] }>({
      mode: "store",
      op: "patch",
      payload: { ops },
    });
    if (result?.errors?.length) {
      console.warn("[SDR] store patch reported:", result.errors);
    }
  } catch (error) {
    markUnavailable(error);
  }
}

function followSetOp(entry: FollowEntry): StoreOp {
  const meta = JSON.stringify({
    name: entry.name ?? "",
    image: entry.image ?? null,
    localId: entry.localId ?? null,
    addedAt: entry.addedAt ?? Date.now(),
    endpoint: entry.endpoint ?? "",
  });
  return {
    op: "follow.set",
    endpoint: lower(entry.endpoint),
    id: lower(entry.stashId),
    meta,
    created_at: entry.addedAt ?? Date.now(),
  };
}

/**
 * Mirror the whole ignore record by diffing it against the last synced state.
 * One click becomes one op; a trim or an import becomes the handful of rows it
 * actually touched.
 */
function syncIgnoreRecord(record: IgnoreRecord): void {
  const ops: StoreOp[] = [];
  const next = new Map<string, string>();

  for (const [key, snapshot] of Object.entries(record.scenes ?? {})) {
    const json = JSON.stringify(snapshot);
    next.set(`s:${key}`, json);
    if (syncedIgnore.get(`s:${key}`) === json) continue;
    const { endpoint, id } = splitKey(key);
    ops.push({
      op: "ignore_scene.set",
      endpoint,
      id,
      snapshot: json,
      created_at: (snapshot as { at?: number })?.at,
    });
  }
  for (const [key, snapshot] of Object.entries(record.performers ?? {})) {
    const json = JSON.stringify(snapshot);
    next.set(`p:${key}`, json);
    if (syncedIgnore.get(`p:${key}`) === json) continue;
    const { endpoint, id } = splitKey(key);
    ops.push({
      op: "ignore_performer.set",
      endpoint,
      id,
      snapshot: json,
      created_at: (snapshot as { at?: number })?.at,
    });
  }
  for (const stamped of syncedIgnore.keys()) {
    if (next.has(stamped)) continue;
    const { endpoint, id } = splitKey(stamped.slice(2));
    ops.push({
      op: stamped.startsWith("s:")
        ? "ignore_scene.del"
        : "ignore_performer.del",
      endpoint,
      id,
    });
  }

  syncedIgnore = next;
  submit(ops);
}

/** Register the mirror with the local store; called once at startup. */
export function installStoreSync(): void {
  setIgnoreSyncHandler(syncIgnoreRecord);
}

function syncDiscoverPrefs(raw: string): void {
  if (raw) submit([{ op: "pref.set", key: "discover", value: raw }]);
}

function syncImportPrefs(raw: string): void {
  if (raw) submit([{ op: "pref.set", key: "import", value: raw }]);
}

/**
 * The surface the lazy discover bundle uses. It is a plain object on
 * `window.SDR` because that bundle is not part of this module graph.
 */
export const storeBridge = {
  ready: whenStoreReady,
  patch: submit,
  followSet(entry: FollowEntry): void {
    submit([followSetOp(entry)]);
  },
  followDel(endpoint: string, stashId: string): void {
    submit([
      { op: "follow.del", endpoint: lower(endpoint), id: lower(stashId) },
    ]);
  },
  readMark(key: string, at: number): void {
    submit([{ op: "read.set", key: lower(key), at }]);
  },
  prefs: syncDiscoverPrefs,
  prefsReset(): void {
    submit([{ op: "pref.del", key: "discover" }]);
  },
  notify(value: string): void {
    submit([{ op: "pref.set", key: "notify", value }]);
  },
  importPrefs: syncImportPrefs,
};
