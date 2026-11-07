/**
 * The page's localStorage cache: fresh for 12 hours, usable-but-stale for a
 * week, and small enough to fit the browser's quota.
 *
 * The projection is the point. A raw scene is ~12.5KB, most of it performer
 * records repeated across scenes; at 1500 scenes that is 7.6MB, which the
 * quota refuses — so the cache never wrote and every reload refetched
 * everything. Performers became an index keyed by id, tags became a dictionary
 * index, and a scene dropped to ~1.2KB.
 */
import { LS_PREFIX } from "../state";
import { invalidateLocalMemos } from "./source";

export const CACHE_TTL_MS = 12 * 3600 * 1000;
/** The trending-performer list changes slower than the scene lists. */
export const TRENDING_PERF_CACHE_TTL_MS = 6 * 3600 * 1000;
/** How stale a cached page may be and still be shown while a refresh runs. */
export const CACHE_STALE_MAX_MS = 7 * 24 * 3600 * 1000;
/**
 * A guard against runaway data, not the real limit: the byte budget below is
 * what decides. The projection makes a scene ~1.2KB, so 4000 scenes is far
 * beyond a window's worth.
 */
export const CACHE_SCENES_CAP = 4000;
/** Bump with a format change; keys carry the version, and old ones are swept. */
export const CACHE_FMT = 4;
/** The cover plus fallback candidates; nothing reads past the third. */
export const CACHE_IMAGES_PER_SCENE = 3;
/** The card truncates the description to two lines; 400 characters is plenty. */
export const CACHE_DETAILS_CHARS = 400;
/**
 * One payload's budget: the source's measured quota is ~5.2M chars, and an
 * online window measured 3.0MB, leaving 30% for the other keys.
 */
export const CACHE_BUDGET_CHARS = 3_600_000;

export type Family = "newScenes" | "trending";

export function cacheKey(host: string, family: Family): string {
  return `${LS_PREFIX}${host}:${family}.v${CACHE_FMT}`;
}

export interface CacheEntry {
  fmt?: number;
  sinceIsoDate?: string | null;
  fetchedAt?: number;
  totalSeen?: number;
  perfIndex?: Record<string, PerfIndexEntry>;
  tagDict?: string[];
  scenes?: Array<Record<string, unknown> | null>;
  [key: string]: unknown;
}

/**
 * Shape check on read: bad data is a miss, not an exception.
 *
 * One malformed entry is dropped rather than losing a 1800-scene cache, but an
 * id is special — reads compose `endpoint:id` keys and an `undefined` there
 * becomes a permanently "read" scene.
 */
export function saneCacheEntry(entry: unknown): CacheEntry | null {
  if (!entry || typeof entry !== "object") return null;
  const candidate = entry as CacheEntry;
  if (!Array.isArray(candidate.scenes)) return null;
  let bad = 0;
  const list: Array<Record<string, unknown> | null> = [];
  for (const raw of candidate.scenes) {
    if (!raw || typeof raw !== "object") {
      bad++;
      continue;
    }
    const scene = raw as Record<string, unknown>;
    const id = typeof scene.id === "number" ? String(scene.id) : scene.id;
    if (typeof id !== "string" || !id) {
      bad++;
      continue;
    }
    scene.id = id;
    list.push(scene);
  }
  if (bad) {
    console.warn(
      `[SDR] cache: dropped ${bad} malformed scene entr${bad === 1 ? "y" : "ies"}`
    );
  }
  if (candidate.scenes.length && !list.length) return null;
  candidate.scenes = list;
  return candidate;
}

/** A fresh entry for this window, or null. */
export function cacheRead(
  host: string,
  family: Family,
  wantSince?: string | null
): CacheEntry | null {
  try {
    const raw = localStorage.getItem(cacheKey(host, family));
    if (!raw) return null;
    const entry = saneCacheEntry(JSON.parse(raw));
    if (!entry) return null;
    if (wantSince && entry.sinceIsoDate !== wantSince) return null;
    const age = Date.now() - (entry.fetchedAt || 0);
    if (age < 0 || age > CACHE_TTL_MS) return null;
    return hydrateCacheEntry(entry);
  } catch {
    return null;
  }
}

/** A stale entry, up to a week old — the "show something now" path. */
export function cacheReadStale(
  host: string,
  family: Family
): CacheEntry | null {
  try {
    const raw = localStorage.getItem(cacheKey(host, family));
    if (!raw) return null;
    const entry = saneCacheEntry(JSON.parse(raw));
    if (!entry) return null;
    const age = Date.now() - (entry.fetchedAt || 0);
    if (age < 0 || age > CACHE_STALE_MAX_MS) return null;
    return hydrateCacheEntry(entry);
  } catch {
    return null;
  }
}

/**
 * One performer as the cache keeps it: name and image, plus the profile fields
 * the card draws (gender, birth date, country). Short keys keep the cache
 * small — a page can hold hundreds of performers.
 */
export interface PerfIndexEntry {
  n?: string;
  i?: string;
  g?: string;
  b?: string;
  c?: string;
}

/** Restores the performer and tag structures the callers expect. */
export function hydrateCacheEntry(entry: CacheEntry | null): CacheEntry | null {
  if (!entry || entry.fmt !== CACHE_FMT) return entry;
  const index = entry.perfIndex || {};
  const scenes = (entry.scenes || []) as Array<Record<string, unknown>>;
  for (const scene of scenes) {
    if (!scene?.performers) continue;
    scene.performers = (scene.performers as string[]).map((performerId) => {
      const record = index[String(performerId)] || {};
      const performer: Record<string, unknown> = {
        id: performerId,
        name: record.n || "",
      };
      if (record.i) performer.images = [{ url: record.i }];
      if (record.g) performer.gender = record.g;
      if (record.b) performer.birth_date = record.b;
      if (record.c) performer.country = record.c;
      return { performer };
    });
  }
  const dict = Array.isArray(entry.tagDict) ? entry.tagDict : null;
  if (dict) {
    for (const scene of scenes) {
      if (!scene || !Array.isArray(scene.tags)) continue;
      scene.tags = (scene.tags as Array<number | string>)
        .map((tagIndex) => ({
          name:
            typeof dict[tagIndex as number] === "string"
              ? dict[tagIndex as number]
              : "",
        }))
        .filter((tag) => tag.name);
    }
    delete entry.tagDict;
  }
  return entry;
}

/** The projection: what a card or a count needs, and nothing more. */
export function slimSceneForCache(
  scene: Record<string, unknown>,
  perfIndex: Record<string, PerfIndexEntry>,
  tagDict: string[],
  tagIdx: Record<string, number>
): Record<string, unknown> {
  if (!scene || typeof scene !== "object") return scene;
  const performers: string[] = [];
  const tags: number[] = [];
  const images: Array<{ url: string }> = [];
  for (const entry of (scene.performers as Array<{
    performer?: {
      id?: unknown;
      name?: string;
      gender?: string | null;
      birth_date?: string | null;
      country?: string | null;
      images?: Array<{ url?: string }>;
    };
  }> | null) ?? []) {
    const performer = entry?.performer;
    if (!performer?.id) continue;
    const id = String(performer.id);
    if (!perfIndex[id]) {
      const record: PerfIndexEntry = { n: performer.name || "" };
      const url = performer.images?.[0]?.url;
      if (url) record.i = url;
      if (performer.gender) record.g = String(performer.gender);
      if (performer.birth_date) record.b = String(performer.birth_date);
      if (performer.country) record.c = String(performer.country);
      perfIndex[id] = record;
    }
    performers.push(id);
  }
  for (const tag of (scene.tags as Array<{ name?: string }> | null) ?? []) {
    const name = tag?.name;
    if (!name) continue;
    let index: number | undefined = tagIdx[name];
    if (index === undefined) {
      index = tagDict.length;
      tagDict.push(name);
      tagIdx[name] = index;
    }
    tags.push(index);
  }
  for (const image of (
    (scene.images as Array<{ url?: string }> | null) ?? []
  ).slice(0, CACHE_IMAGES_PER_SCENE)) {
    if (image && typeof image.url === "string" && image.url) {
      images.push({ url: image.url });
    }
  }
  return {
    id: scene.id,
    title: scene.title,
    code: scene.code,
    release_date: scene.release_date,
    duration: scene.duration,
    director: scene.director,
    details:
      typeof scene.details === "string"
        ? scene.details.slice(0, CACHE_DETAILS_CHARS)
        : scene.details,
    studio: scene.studio
      ? {
          id: (scene.studio as { id?: unknown }).id,
          name: (scene.studio as { name?: unknown }).name,
        }
      : scene.studio,
    performers,
    tags,
    images,
    urls: ((scene.urls as Array<{ url?: string }> | null) ?? []).map((url) => ({
      url: url?.url,
    })),
  };
}

/** Writes the projection, trimming to the budget if it does not fit. */
export function cacheWrite(
  host: string,
  family: Family,
  sinceIsoDate: string | null,
  scenes: Array<Record<string, unknown> | null>
): void {
  const key = cacheKey(host, family);
  try {
    const perfIndex: Record<string, PerfIndexEntry> = {};
    const tagDict: string[] = [];
    const tagIdx: Record<string, number> = Object.create(null);
    let store: Array<Record<string, unknown>> = [];
    let seen = 0;
    for (const scene of scenes || []) {
      if (!scene) continue;
      seen++;
      store.push(slimSceneForCache(scene, perfIndex, tagDict, tagIdx));
    }
    if (store.length > CACHE_SCENES_CAP) {
      store = store
        .slice()
        .sort((a, b) =>
          String(b.release_date || "").localeCompare(
            String(a.release_date || "")
          )
        )
        .slice(0, CACHE_SCENES_CAP);
    }
    const build = () => {
      // Keep only the performers still referenced after trimming.
      const used: Record<string, true> = {};
      const index: Record<string, PerfIndexEntry> = {};
      for (const scene of store) {
        for (const id of (scene.performers as string[] | undefined) ?? []) {
          used[String(id)] = true;
        }
      }
      for (const id of Object.keys(perfIndex)) {
        const record = perfIndex[id];
        if (used[id] && record) index[id] = record;
      }
      return JSON.stringify({
        fmt: CACHE_FMT,
        sinceIsoDate: sinceIsoDate || null,
        fetchedAt: Date.now(),
        // The pre-trim count, so a read can tell how many scenes were dropped.
        totalSeen: seen,
        perfIndex: index,
        tagDict,
        scenes: store,
      });
    };
    let payload = build();
    // Over budget: drop the oldest 30% and try again, up to four times.
    for (
      let attempt = 0;
      attempt < 4 && payload.length > CACHE_BUDGET_CHARS && store.length > 1;
      attempt++
    ) {
      store = store.slice(0, Math.max(1, Math.floor(store.length * 0.7)));
      payload = build();
    }
    localStorage.setItem(key, payload);
    // Old versions of the same family would otherwise keep their quota.
    const stale: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (
        name &&
        name.indexOf(`${LS_PREFIX}${host}:${family}.`) === 0 &&
        name !== key
      ) {
        stale.push(name);
      }
    }
    for (const name of stale) localStorage.removeItem(name);
    if (payload.length > CACHE_BUDGET_CHARS * 0.9) {
      console.warn(
        "[SDR] discover cache near budget:",
        family,
        payload.length,
        "chars,",
        store.length,
        "scenes"
      );
    }
  } catch (error) {
    // A failed write means a full refetch next time: say so, never swallow it.
    console.warn(
      "[SDR] discover cache write failed:",
      family,
      (error as Error | null)?.name ?? error
    );
  }
}

/** The refresh button and a source switch clear this source's page caches. */
export function cacheInvalidate(host: string): void {
  try {
    const stale: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (name && name.indexOf(`${LS_PREFIX}${host}:`) === 0) stale.push(name);
    }
    for (const name of stale) localStorage.removeItem(name);
  } catch {
    /* nothing to clear */
  }
  invalidateLocalMemos();
}

/**
 * Old cache versions whose source was never visited again.
 *
 * `cacheWrite` only clears its own family; a source that is no longer opened
 * keeps its previous-version entry forever. Measured: one source's stale
 * `.v2` entry was 410KB, and all orphans together were 83% of the plugin's
 * storage.
 *
 * Only keys shaped `<host>:<family>.v<N>` are candidates — `local.v1`,
 * `follow.v1` and friends carry their own version numbers, and
 * deleting "anything ending in .v1" would delete user data. The host may
 * contain a port, so the pattern allows any prefix before the family name.
 *
 * `studios` stays in the pattern although no code writes it any more: the
 * view it cached is gone, and its keys would otherwise sit at the current
 * format version and never be swept.
 */
const CACHE_KEY_TAIL_RE = /^(.*):(newScenes|trending|studios)\.v(\d+)$/;
const RETIRED_FAMILIES: Record<string, true> = { studios: true };

export function sweepOrphanCaches(): { removed: number; chars: number } {
  let removed = 0;
  let chars = 0;
  try {
    const stale: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.indexOf(LS_PREFIX) !== 0) continue;
      const match = CACHE_KEY_TAIL_RE.exec(key.slice(LS_PREFIX.length));
      if (!match) continue;
      // A retired family is stale whatever its version; the others only when
      // they predate the current format.
      if (
        !RETIRED_FAMILIES[match[2] as string] &&
        Number(match[3]) === CACHE_FMT
      )
        continue;
      stale.push(key);
    }
    for (const key of stale) {
      let size = key.length;
      try {
        size += (localStorage.getItem(key) || "").length;
      } catch {
        /* the size is only for the log line */
      }
      try {
        localStorage.removeItem(key);
        removed++;
        chars += size;
      } catch {
        /* a locked key is skipped */
      }
    }
  } catch {
    /* no storage: nothing to sweep */
  }
  if (removed) {
    console.info(
      `[SDR] swept ${removed} orphan cache key(s), freed ~${chars} chars`
    );
  }
  return { removed, chars };
}
