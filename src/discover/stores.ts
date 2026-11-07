/**
 * The Discover page's follow record and its server mirror.
 *
 * It lives in `localStorage` under the page's prefix and is mirrored into the
 * plugin's own store when the bridge exists (an older install or a host without
 * Python simply keeps the local copy).
 */
export const FOLLOW_KEY = "SDR:dp:follow.v1";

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

interface Bridge {
  followSet?(entry: FollowEntry): void;
  followDel?(endpoint: string, stashId: string): void;
  prefs?(raw: string): void;
  prefsReset?(): void;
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

export function storePrefs(raw: string): void {
  storeBridge()?.prefs?.(raw);
}

export function storePrefsReset(): void {
  storeBridge()?.prefsReset?.();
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

