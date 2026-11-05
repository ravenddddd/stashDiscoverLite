import { callBoxGQL } from "../api/boxes";
import { type StashBox, boxKey, getStashBoxes } from "../config/boxes";
import { BOX_TIMEOUT_MS } from "../lib/http";
import { tc } from "../lib/i18n";

/**
 * The ignore records, kept in one localStorage key.
 *
 * The key is global on purpose: the refresh path deletes every
 * `SDR:dp:<host>:` key, and an ignore record that disappears on refresh is a
 * lost decision, not a stale cache. Each record is a snapshot rather than an
 * id — the management page has to show what was ignored without querying a box,
 * and delisted scenes cannot be looked up at all.
 */

export const DP_IGNORE_KEY = "SDR:dp:ignore.v1";
export const IGNORE_MAX_PER_KIND = 3000;
export const IGNORE_MAX_CHARS = 1_000_000;
export const IGNORE_SNAPSHOT_P = 4;

export const IGN_TEXT_CAP = {
  title: 200,
  studio: 80,
  code: 40,
  date: 20,
  name: 120,
  alias: 60,
} as const;

export const IGNORE_ENRICHED_EVENT = "sdr:ign-enriched";

export interface SceneIgnoreSnapshot {
  at: number;
  title: string;
  date: string;
  code: string;
  cover: string;
  studio: string;
  p: string[];
}

export interface PerformerIgnoreSnapshot {
  at: number;
  name: string;
  image: string;
  alias_list?: string[];
  country?: string;
  birthdate?: string;
  gender?: string;
}

export interface IgnoreRecord {
  scenes: Record<string, SceneIgnoreSnapshot>;
  performers: Record<string, PerformerIgnoreSnapshot>;
  trimmed: number;
}

export interface IgnoreWriteResult {
  ok: boolean;
  dropped: number;
  error?: string;
}

export interface IgnoreSceneResult extends IgnoreWriteResult {
  key?: string;
}

interface BoxSceneLike {
  id?: string;
  title?: string;
  code?: string;
  release_date?: string;
  studio?: { name?: string };
  performers?: Array<{ performer?: { name?: string } }>;
  images?: Array<{ url?: string }>;
}

interface IgnoreSceneInput {
  scene?: BoxSceneLike;
  endpoint?: string;
  images?: Array<{ url?: string }>;
}

interface IgnorePerformerInput {
  endpoint?: string;
  stashId?: string;
  name?: string;
  image?: string;
  aliases?: string[];
  country?: string;
  birthdate?: string;
  gender?: string;
}

let memo: IgnoreRecord | null = null;
const enrichedTried: Record<string, true> = {};

/**
 * Called after a successful local write, so the server store can mirror the
 * change. Injected rather than imported to keep this module free of a runtime
 * dependency on the sync layer.
 */
type IgnoreSyncHandler = (record: IgnoreRecord) => void;
let syncHandler: IgnoreSyncHandler | null = null;

export function setIgnoreSyncHandler(handler: IgnoreSyncHandler | null): void {
  syncHandler = handler;
}

/** Drop the parsed copy so a hydrate can replace what the page started with. */
export function resetIgnoreMemo(): void {
  memo = null;
}

export function ignoreKey(endpoint: string, id: string): string {
  return `${String(endpoint ?? "").toLowerCase()}:${String(id ?? "").toLowerCase()}`;
}

export function ignClip(value: unknown, max: number): string {
  const text = String(value ?? "").trim();
  return text.length > max ? text.slice(0, max) : text;
}

export function ignClipList(
  list: unknown,
  take: number,
  cap: number
): string[] | null {
  if (!Array.isArray(list) || list.length === 0) return null;
  return list
    .slice(0, take)
    .map((item) => ignClip(item, cap))
    .filter((item) => !!item);
}

/**
 * The record, parsed once and kept in memory.
 *
 * Every scene on the page asks whether it is ignored; reading localStorage per
 * question was measurable. The memo is shared, so a write must go through
 * `ignoreWrite` rather than editing a copy.
 */
export function ignoreStore(): IgnoreRecord {
  if (memo) return memo;

  const record: IgnoreRecord = { scenes: {}, performers: {}, trimmed: 0 };
  try {
    const raw = localStorage.getItem(DP_IGNORE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<IgnoreRecord>) : null;
    if (parsed && typeof parsed === "object") {
      if (parsed.scenes && typeof parsed.scenes === "object") {
        record.scenes = parsed.scenes;
      }
      if (parsed.performers && typeof parsed.performers === "object") {
        record.performers = parsed.performers;
      }
      if (typeof parsed.trimmed === "number" && parsed.trimmed > 0) {
        record.trimmed = parsed.trimmed;
      }
    }
  } catch (error) {
    // Unreadable JSON: run with an empty record rather than break the feature,
    // and overwrite it on the next write.
    console.warn(
      "[SDR] ignore store unreadable:",
      (error as Error)?.message || error
    );
  }

  memo = record;
  return record;
}

function ignorePayload(record: IgnoreRecord, dropped: number): string {
  return JSON.stringify({
    scenes: record.scenes,
    performers: record.performers,
    trimmed: (record.trimmed || 0) + (dropped || 0),
  });
}

/**
 * Enforces both caps: records per kind and total characters.
 *
 * Nothing expires on a timer. An old scene can come back when the window is
 * widened, and a future export would already be incomplete. Over the cap, only
 * the oldest go, and the running total of what was dropped is kept for the
 * management page to show.
 */
function ignoreTrim(record: IgnoreRecord): {
  payload: string;
  dropped: number;
} {
  let dropped = 0;

  for (const kind of ["scenes", "performers"] as const) {
    const bag = record[kind];
    const keys = Object.keys(bag);
    if (keys.length <= IGNORE_MAX_PER_KIND) continue;
    keys.sort((a, b) => (bag[a]?.at ?? 0) - (bag[b]?.at ?? 0));
    for (let i = 0; i < keys.length - IGNORE_MAX_PER_KIND; i++) {
      const key = keys[i];
      if (key === undefined) continue;
      delete bag[key];
      dropped++;
    }
  }

  let payload = ignorePayload(record, dropped);
  // Budget: drop the oldest across both kinds until the package fits.
  while (payload.length > IGNORE_MAX_CHARS) {
    let kind: "scenes" | "performers" | null = null;
    let key: string | null = null;
    let oldest = Number.POSITIVE_INFINITY;

    for (const candidate of ["scenes", "performers"] as const) {
      const bag = record[candidate];
      for (const bagKey of Object.keys(bag)) {
        const at = bag[bagKey]?.at ?? 0;
        if (at < oldest) {
          oldest = at;
          kind = candidate;
          key = bagKey;
        }
      }
    }

    if (!kind || !key) break;
    delete record[kind][key];
    dropped++;
    payload = ignorePayload(record, dropped);
  }

  record.trimmed = (record.trimmed || 0) + dropped;
  return { payload, dropped };
}

/**
 * Writes the record back. A failure is reported rather than swallowed: a lost
 * cache entry is a refresh, a lost ignore record is a lost decision.
 */
export function ignoreWrite(): IgnoreWriteResult {
  const record = ignoreStore();
  const { payload, dropped } = ignoreTrim(record);
  try {
    localStorage.setItem(DP_IGNORE_KEY, payload);
    if (syncHandler) {
      try {
        syncHandler(record);
      } catch {
        // Mirroring must never make the local write look like a failure.
      }
    }
    return { ok: true, dropped };
  } catch (error) {
    return {
      ok: false,
      dropped,
      error: (error as Error)?.name || String(error),
    };
  }
}

export function ignoreScene(item: IgnoreSceneInput): IgnoreSceneResult {
  const scene = item?.scene ?? {};
  const endpoint = String(item?.endpoint ?? "").toLowerCase();
  if (!endpoint || !scene.id) return { ok: false, dropped: 0, error: "no key" };

  const record = ignoreStore();
  const key = ignoreKey(endpoint, scene.id);
  if (!record.scenes[key]) {
    const images = item.images?.length ? item.images : scene.images || [];
    const names: string[] = [];
    for (const entry of scene.performers ?? []) {
      const performer = entry?.performer;
      if (performer?.name && names.length < IGNORE_SNAPSHOT_P) {
        names.push(performer.name);
      }
    }

    record.scenes[key] = {
      at: Date.now(),
      title: ignClip(scene.title, IGN_TEXT_CAP.title),
      date: ignClip(scene.release_date, IGN_TEXT_CAP.date),
      code: ignClip(scene.code, IGN_TEXT_CAP.code),
      cover: images[0]?.url || "",
      studio: ignClip(scene.studio?.name, IGN_TEXT_CAP.studio),
      p: names
        .map((name) => ignClip(name, IGN_TEXT_CAP.alias))
        .filter((name) => !!name),
    };
  }

  const result = ignoreWrite();
  return { ...result, key };
}

export function ignorePerformer(
  input: IgnorePerformerInput
): IgnoreSceneResult {
  const data = input ?? {};
  const endpoint = String(data.endpoint ?? "").toLowerCase();
  if (!endpoint || !data.stashId) {
    return { ok: false, dropped: 0, error: "no key" };
  }

  const record = ignoreStore();
  const key = ignoreKey(endpoint, data.stashId);
  if (!record.performers[key]) {
    const snapshot: PerformerIgnoreSnapshot = {
      at: Date.now(),
      name: ignClip(data.name, IGN_TEXT_CAP.name),
      image: data.image || "",
    };
    // Aliases only when they are already at hand; the management page searches
    // them, and they cost about ten characters a record.
    const aliases = ignClipList(data.aliases, 12, IGN_TEXT_CAP.alias);
    if (aliases?.length) snapshot.alias_list = aliases;
    // The management page shows flag/age/gender. They are already on the box's
    // performer object; storing them keeps that page at zero requests.
    if (data.country) snapshot.country = String(data.country).slice(0, 4);
    if (data.birthdate)
      snapshot.birthdate = String(data.birthdate).slice(0, 10);
    if (data.gender) snapshot.gender = String(data.gender).slice(0, 24);
    record.performers[key] = snapshot;
  }

  const result = ignoreWrite();
  return { ...result, key };
}

function boxForEndpoint(boxes: StashBox[], endpoint: string): StashBox | null {
  const wanted = String(endpoint ?? "")
    .trim()
    .toLowerCase();
  if (!wanted) return null;

  for (const box of boxes ?? []) {
    const full = String(box.endpoint ?? "").toLowerCase();
    if (!full) continue;
    if (full === wanted) return box;

    // The stored endpoint may be a full URL or a short name ("stashdb").
    // Compare hosts, and accept either containing the other.
    const host = full.replace(/^[a-z]+:\/\//, "").split("/")[0];
    if (
      host &&
      (host === wanted ||
        host.indexOf(wanted) !== -1 ||
        wanted.indexOf(host) !== -1)
    ) {
      return box;
    }
    if (String(box.name ?? "").toLowerCase() === wanted) return box;
  }

  return null;
}

/**
 * Fills the country/birthday/gender/alias fields into older records.
 *
 * Ignoring happens from three places, and how much is known depends on where.
 * This asks a box once per record for what is missing, never twice, and only
 * for a bounded number per call. One event at the end, so the management page
 * redraws once.
 */
export async function backfillIgnoredPerformers(limit = 12): Promise<number> {
  const record = ignoreStore();
  const todo = Object.keys(record.performers ?? {}).filter((key) => {
    if (enrichedTried[key]) return false;
    const value = record.performers[key];
    return !value?.country && !value?.birthdate && !value?.gender;
  });
  if (todo.length === 0) return 0;

  const batch = todo.slice(0, limit);
  for (const key of batch) enrichedTried[key] = true;

  try {
    const boxes = await getStashBoxes();
    let enriched = 0;

    for (const key of batch) {
      // The key is "endpoint:stashId" and the endpoint contains a colon, so the
      // split has to be from the right.
      const cut = String(key).lastIndexOf(":");
      const box = cut > 0 ? boxForEndpoint(boxes, key.slice(0, cut)) : null;
      const id = cut > 0 ? key.slice(cut + 1) : "";
      if (!box || !id) continue;

      try {
        const result = await callBoxGQL<{
          findPerformer?: {
            country?: string;
            birth_date?: string;
            gender?: string;
            aliases?: string[];
          };
        }>(
          box.endpoint,
          boxKey(box),
          "query($id:ID!){findPerformer(id:$id){id gender birth_date country aliases}}",
          { id },
          BOX_TIMEOUT_MS
        );
        const performer = result?.findPerformer;
        if (!performer) continue;

        const current = ignoreStore().performers[key];
        if (!current) continue; // restored while the request was in flight
        if (current.country || current.birthdate || current.gender) continue;

        let wrote = false;
        if (performer.country) {
          current.country = String(performer.country).slice(0, 4);
          wrote = true;
        }
        if (performer.birth_date) {
          current.birthdate = String(performer.birth_date).slice(0, 10);
          wrote = true;
        }
        if (performer.gender) {
          current.gender = String(performer.gender).slice(0, 24);
          wrote = true;
        }
        if (
          !current.alias_list?.length &&
          performer.aliases &&
          performer.aliases.length
        ) {
          current.alias_list = performer.aliases.slice(0, 12);
          wrote = true;
        }
        if (!wrote) continue;

        ignoreWrite();
        enriched++;
      } catch {
        // One record failing does not stop the rest.
      }
    }

    if (enriched > 0) {
      try {
        window.dispatchEvent(
          new CustomEvent(IGNORE_ENRICHED_EVENT, { detail: enriched })
        );
      } catch {
        // The event is best-effort; the records are already written.
      }
    }
    return enriched;
  } catch {
    return 0;
  }
}

export function ignoreRemove(
  kind: string,
  key: string
): IgnoreWriteResult & { removed: number } {
  const record = ignoreStore();
  const bag = kind === "performers" ? record.performers : record.scenes;
  if (!bag[key]) return { ok: true, dropped: 0, removed: 0 };
  delete bag[key];
  return { ...ignoreWrite(), removed: 1 };
}

export function ignoreRestoreAll(
  kind: string
): IgnoreWriteResult & { removed: number } {
  const record = ignoreStore();
  const bag = kind === "performers" ? "performers" : "scenes";
  const removed = Object.keys(record[bag]).length;
  record[bag] = {};
  return { ...ignoreWrite(), removed };
}

export interface IgnoreImportResult {
  ok: boolean;
  added: number;
  skipped: number;
  invalid: number;
  fileVersion: number;
  dropped: number;
  error: string;
}

/** The store's public surface, mirrored to the discover page. */
export const dpIgnore = {
  key: ignoreKey,
  store: ignoreStore,
  scenes: () => ignoreStore().scenes,
  performers: () => ignoreStore().performers,
  isSceneIgnored: (endpoint: string, sceneId: string) =>
    !!ignoreStore().scenes[ignoreKey(endpoint, sceneId)],
  isPerformerIgnored: (endpoint: string, stashId: string) =>
    !!ignoreStore().performers[ignoreKey(endpoint, stashId)],
  ignoreScene,
  ignorePerformer,
  remove: ignoreRemove,
  restoreAll: ignoreRestoreAll,
  trimmed: () => ignoreStore().trimmed || 0,
  count: () => {
    const record = ignoreStore();
    return {
      scenes: Object.keys(record.scenes).length,
      performers: Object.keys(record.performers).length,
    };
  },
  backfillPerformers: backfillIgnoredPerformers,

  /**
   * The export format, fixed at v1: version, exportedAt (display only),
   * trimmed (display only), and the two snapshot maps.
   */
  exportJSON(): string {
    const record = ignoreStore();
    return JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        trimmed: record.trimmed || 0,
        scenes: record.scenes,
        performers: record.performers,
      },
      null,
      2
    );
  },

  /**
   * The inverse of the export. Only keys the record does not already have are
   * added — an existing record carries the time the user actually ignored it,
   * and an import must not quietly rewrite that decision. Unknown fields are
   * not carried through: the record is rebuilt from the v1 shape only.
   */
  importJSON(text: unknown): IgnoreImportResult {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(String(text ?? "")) as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        error: tc("JSON 解析失败", "not valid JSON"),
        added: 0,
        skipped: 0,
        invalid: 0,
        fileVersion: 0,
        dropped: 0,
      };
    }
    if (!parsed || typeof parsed !== "object") {
      return {
        ok: false,
        error: tc("不是忽略记录文件", "not an ignore-list file"),
        added: 0,
        skipped: 0,
        invalid: 0,
        fileVersion: 0,
        dropped: 0,
      };
    }

    const record = ignoreStore();
    let added = 0;
    let skipped = 0;
    let invalid = 0;
    // Version handshake: v1 is the current shape. A newer file is read with the
    // known fields and the version is reported, not guessed at.
    const fileVersion = Number(parsed.version) || 1;

    for (const kind of ["scenes", "performers"] as const) {
      const source = parsed[kind];
      if (!source || typeof source !== "object") continue;

      for (const key of Object.keys(source as Record<string, unknown>)) {
        if (key.indexOf(":") < 1) {
          invalid++;
          continue;
        }
        if (record[kind][key]) {
          skipped++;
          continue;
        }
        const value = (source as Record<string, unknown>)[key];
        if (!value || typeof value !== "object") {
          invalid++;
          continue;
        }

        const sourceRecord = value as Record<string, unknown>;
        if (kind === "scenes") {
          record.scenes[key] = {
            at: Number(sourceRecord.at) || 0,
            title: ignClip(sourceRecord.title, IGN_TEXT_CAP.title),
            code: ignClip(sourceRecord.code, IGN_TEXT_CAP.code),
            date: ignClip(sourceRecord.date, IGN_TEXT_CAP.date),
            studio: ignClip(sourceRecord.studio, IGN_TEXT_CAP.studio),
            cover: String(sourceRecord.cover || ""),
            p: Array.isArray(sourceRecord.p)
              ? sourceRecord.p
                  .slice(0, IGNORE_SNAPSHOT_P)
                  .map((item) => ignClip(item, IGN_TEXT_CAP.alias))
                  .filter((item) => !!item)
              : [],
          };
        } else {
          const snapshot: PerformerIgnoreSnapshot = {
            at: Number(sourceRecord.at) || 0,
            name: ignClip(sourceRecord.name, IGN_TEXT_CAP.name),
            image: String(sourceRecord.image || ""),
          };
          const aliases = ignClipList(
            sourceRecord.alias_list,
            12,
            IGN_TEXT_CAP.alias
          );
          if (aliases?.length) snapshot.alias_list = aliases;
          if (sourceRecord.country) {
            snapshot.country = String(sourceRecord.country).slice(0, 4);
          }
          if (sourceRecord.birthdate) {
            snapshot.birthdate = String(sourceRecord.birthdate).slice(0, 10);
          }
          if (sourceRecord.gender) {
            snapshot.gender = String(sourceRecord.gender).slice(0, 24);
          }
          record.performers[key] = snapshot;
        }
        added++;
      }
    }

    const write = ignoreWrite();
    return {
      ok: write.ok,
      added,
      skipped,
      invalid,
      fileVersion,
      dropped: write.dropped || 0,
      error: write.ok
        ? ""
        : tc(
            "浏览器存储写不进去（可能已满）",
            "browser storage rejected the write (probably full)"
          ),
    };
  },

  /** Re-reads the record after it may have been changed elsewhere. */
  reload(): IgnoreRecord {
    memo = null;
    return ignoreStore();
  },
};
