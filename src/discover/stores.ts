/**
 * The Discover page's follow and read records, and the server mirror.
 *
 * Both live in `localStorage` under the page's prefix and are mirrored into the
 * plugin's own store when the bridge exists (an older install or a host without
 * Python simply keeps the local copy). The read record is parsed once and kept
 * in memory: the list render and the unread count ask per scene, and a parse
 * per question was measurable.
 */
import { notifyItems, pageState } from "./state";

export const FOLLOW_KEY = "SDR:dp:follow.v1";
export const READ_KEY = "SDR:dp:read.v1";
export const UNREAD_KEY = "SDR:dp:unread.v1";
export const UNREAD_CHANGED_EVENT = "sdr:unread-changed";

/** Read marks expire after a week, matching the browser's own rule. */
export const READ_TTL_MS = 7 * 24 * 3600 * 1000;

export interface FollowEntry {
  stashId: string;
  endpoint?: string;
  name?: string;
  image?: string | null;
  localId?: string | null;
  addedAt?: number;
}

interface FollowRecord {
  performers: Record<string, FollowEntry>;
}

interface ReadRecord {
  marks: Record<string, number>;
}

interface Bridge {
  followSet?(entry: FollowEntry): void;
  followDel?(endpoint: string, stashId: string): void;
  readMark?(key: string, at: number): void;
  prefs?(raw: string): void;
  prefsReset?(): void;
  notify?(value: unknown): void;
}

/**
 * The server bridge, owned by the main bundle. Absent means every mirror call
 * is a no-op and `localStorage` behaves exactly as it did before the store.
 */
export function storeBridge(): Bridge | null {
  const api = window as Window & { SDR?: { store?: Bridge } };
  return api.SDR?.store ?? null;
}

export function storeFollowSet(entry: FollowEntry): void {
  storeBridge()?.followSet?.(entry);
}

export function storeFollowDel(endpoint: string, stashId: string): void {
  storeBridge()?.followDel?.(endpoint, stashId);
}

export function storeReadMark(key: string, at: number): void {
  storeBridge()?.readMark?.(key, at);
}

export function storePrefs(raw: string): void {
  storeBridge()?.prefs?.(raw);
}

export function storePrefsReset(): void {
  storeBridge()?.prefsReset?.();
}

export function storeNotify(value: unknown): void {
  storeBridge()?.notify?.(value);
}

// ─── Follows ──────────────────────────────────────────────────────────────

export function followStore(): FollowRecord {
  try {
    const raw = localStorage.getItem(FOLLOW_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<FollowRecord>) : null;
    return parsed && typeof parsed === "object" && parsed.performers
      ? (parsed as FollowRecord)
      : { performers: {} };
  } catch {
    return { performers: {} };
  }
}

/** Newest first. */
export function followList(): FollowEntry[] {
  const performers = followStore().performers;
  return Object.keys(performers)
    .map((key) => performers[key] as FollowEntry)
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

export function followHas(stashId: string | number): boolean {
  return !!followStore().performers[String(stashId)];
}

/** Adds or removes, mirrors the change, and reports the new state. */
export function followToggle(meta: {
  stashId: string | number;
  endpoint?: string;
  name?: string;
  image?: string | null;
  localId?: string | null;
}): boolean {
  const store = followStore();
  const key = String(meta.stashId);
  if (store.performers[key]) {
    delete store.performers[key];
  } else {
    store.performers[key] = {
      stashId: key,
      endpoint: meta.endpoint || "",
      name: meta.name || "",
      image: meta.image || null,
      localId: meta.localId || null,
      addedAt: Date.now(),
    };
  }
  try {
    localStorage.setItem(FOLLOW_KEY, JSON.stringify(store));
  } catch {
    /* the server mirror below still carries it */
  }
  const entry = store.performers[key];
  if (entry) storeFollowSet(entry);
  else storeFollowDel(meta.endpoint || "", key);
  return !!entry;
}

// ─── Read marks ───────────────────────────────────────────────────────────

let readCache: ReadRecord | null = null;

export function readStore(): ReadRecord {
  if (readCache) return readCache;
  try {
    const raw = localStorage.getItem(READ_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<ReadRecord>) : null;
    readCache =
      parsed && typeof parsed === "object" && parsed.marks
        ? (parsed as ReadRecord)
        : { marks: {} };
  } catch {
    readCache = { marks: {} };
  }
  return readCache;
}

/** Drop the in-memory copy so a hydrate can replace it. */
export function resetReadMemo(): void {
  readCache = null;
}

export function sceneKey(endpoint: string, sceneId: string | number): string {
  return `${String(endpoint).toLowerCase()}:${String(sceneId).toLowerCase()}`;
}

export function readIs(endpoint: string, sceneId: string | number): boolean {
  return !!readStore().marks[sceneKey(endpoint, sceneId)];
}

export function readMark(endpoint: string, sceneId: string | number): void {
  const store = readStore();
  const now = Date.now();
  const key = sceneKey(endpoint, sceneId);
  store.marks[key] = now;
  // Expiry is swept on write rather than on a timer.
  for (const mark of Object.keys(store.marks)) {
    const at = store.marks[mark];
    if (at !== undefined && now - at > READ_TTL_MS) delete store.marks[mark];
  }
  try {
    localStorage.setItem(READ_KEY, JSON.stringify(store));
  } catch {
    /* the server mirror below still carries it */
  }
  storeReadMark(key, now);
}

export function readMarkAll(pairs: Array<[string, string | number]>): void {
  for (const [endpoint, sceneId] of pairs) readMark(endpoint, sceneId);
}

// ─── Unread count ─────────────────────────────────────────────────────────

interface GroupLike {
  performer?: { stashId?: string | number | null } | null;
  items?: Array<{
    endpoint: string;
    scene: { id: string | number; release_date?: string | null };
  }>;
}

interface LatestLike {
  actorsWithNew?: GroupLike[] | null;
}

/**
 * Followed performers' new scenes minus the ones opened, under the preview
 * rule (`notifyItems`). The nav badge and this page's follow tab both listen to
 * the event this emits.
 */
export function computeUnread(data: LatestLike | null | undefined): number {
  if (!data) return 0;
  const performers = followStore().performers;
  if (!Object.keys(performers).length) return 0;
  let count = 0;
  for (const group of data.actorsWithNew || []) {
    if (!performers[String(group.performer?.stashId)]) continue;
    for (const item of notifyItems(group)) {
      if (!readIs(item.endpoint, item.scene.id)) count++;
    }
  }
  return count;
}

/** The page's unread count, from the latest dataset it already holds. */
export function emitUnread(): void {
  publishUnread(computeUnread(pageState.d.latest as LatestLike | null));
}

/** Stores the count for the nav badge to restore on a hard refresh, then announces it. */
export function publishUnread(count: number): void {
  try {
    localStorage.setItem(
      UNREAD_KEY,
      JSON.stringify({ n: count, at: Date.now() })
    );
  } catch {
    /* the event below still reaches both bundles */
  }
  try {
    window.dispatchEvent(
      new CustomEvent(UNREAD_CHANGED_EVENT, { detail: count })
    );
  } catch {
    /* a browser without CustomEvent support simply keeps the badge stale */
  }
}
