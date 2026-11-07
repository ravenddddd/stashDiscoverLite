/**
 * Which source the page reads, and the local library lookups it needs.
 *
 * The source comes from the page's own preference, then the plugin setting,
 * then the first configured box. The local queries are memoised for the
 * session: a refresh or a save invalidates them, because the ownership map is
 * exactly what a save changes.
 */
import { dpPrefs } from "../state";
import type { Box } from "./box";

export interface BoxLike {
  name?: string;
  endpoint: string;
  api_key?: string;
}

export interface Source {
  name?: string;
  endpoint: string;
  apiKey: string;
  host: string;
}

export function hostOf(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return String(endpoint ?? "");
  }
}

/**
 * The selected box: the stored endpoint, then a stored name (an old value or
 * the yml `preferredBox` fragment), then the first box.
 */
export function resolveSource(
  boxes: readonly BoxLike[],
  ymlSettings: { preferredBox?: string } | null | undefined
): Source | null {
  const wanted =
    String(dpPrefs().source ?? "") || ymlSettings?.preferredBox || "";
  let pick: BoxLike | null = null;
  if (wanted) {
    pick = boxes.find((box) => box.endpoint === wanted) ?? null;
    if (!pick) pick = boxes.find((box) => box.name === wanted) ?? null;
  }
  if (!pick) pick = boxes[0] ?? null;
  return pick
    ? {
        name: pick.name,
        endpoint: pick.endpoint,
        apiKey: pick.api_key || "",
        host: hostOf(pick.endpoint),
      }
    : null;
}

export interface LinkedPerformer {
  localId: string;
  stashId: string;
  /** The source this link belongs to (lower-cased), when the loader had one. */
  endpoint?: string;
  name: string;
  image: string | null;
  favorite: boolean;
  /** The local performer's scene and image counts, for the card's count row. */
  sceneCount?: number;
  imageCount?: number;
  gender?: string | null;
  birthDate?: string | null;
  country?: string | null;
}

/** Local performers linked to this source, and every owned key. */
interface LocalMemo {
  linked: Record<string, Promise<LinkedPerformer[]> | null>;
  owned: Promise<Record<string, true>> | null;
}

let memo: LocalMemo = { linked: {}, owned: null };
/**
 * A save changes `ownedKeys`; the browser snapshot under `local.v1` has no TTL
 * of its own, so the flag makes the next read bypass it.
 */
let localDirty = false;

export function invalidateLocalMemos(): void {
  memo = { linked: {}, owned: null };
  localDirty = true;
}

export function localMemosDirty(): boolean {
  return localDirty;
}

export function markLocalMemosFresh(): void {
  localDirty = false;
}

/**
 * Performers in the library that carry one of these sources' stash ids.
 *
 * `null` means every link the library holds, which is what the mixed feed
 * needs: a performer linked to the source whose scene the feed is showing has
 * to be found, whichever source that is. A list means "only these" — trending
 * still answers for one source.
 */
export function loadLinkedPerformers(
  endpoints: readonly string[] | null,
  callGQL: (query: string) => Promise<Record<string, unknown>>
): Promise<LinkedPerformer[]> {
  const key =
    endpoints === null
      ? "*"
      : [...endpoints]
          .map((e) => e.toLowerCase())
          .sort()
          .join("|");
  const wanted = endpoints === null ? null : new Set(key.split("|"));
  const cached = memo.linked[key];
  if (cached) return cached;
  const request = callGQL(
    "query{findPerformers(filter:{per_page:-1}){performers{id name favorite image_path scene_count image_count gender birthdate country stash_ids{endpoint stash_id}}}}"
  ).then((data) => {
    const out: LinkedPerformer[] = [];
    const block = (data?.findPerformers ?? {}) as {
      performers?: Array<{
        id: unknown;
        name?: string;
        favorite?: boolean;
        image_path?: string | null;
        scene_count?: number;
        image_count?: number;
        gender?: string | null;
        birthdate?: string | null;
        country?: string | null;
        stash_ids?: Array<{ endpoint?: string; stash_id?: string }>;
      }>;
    };
    for (const performer of block.performers ?? []) {
      for (const link of performer.stash_ids ?? []) {
        const endpoint = String(link.endpoint ?? "").toLowerCase();
        if (!link.stash_id) continue;
        if (wanted && !wanted.has(endpoint)) continue;
        out.push({
          localId: String(performer.id),
          stashId: String(link.stash_id),
          endpoint,
          name: performer.name || "",
          image: performer.image_path || null,
          favorite: !!performer.favorite,
          sceneCount: performer.scene_count,
          imageCount: performer.image_count,
          gender: performer.gender,
          birthDate: performer.birthdate,
          country: performer.country,
        });
        // One entry per performer per source, as before; every link when the
        // caller asked for all of them.
        if (wanted) break;
      }
    }
    return out;
  });
  memo.linked[key] = request;
  request.catch(() => {
    if (memo.linked[key] === request) memo.linked[key] = null;
  });
  return request;
}

/** The configured sources as the item wrapper wants them. */
export function boxesOf(boxes: readonly BoxLike[]): Box[] {
  return boxes
    .filter((box) => box?.endpoint)
    .map((box) => ({
      endpoint: box.endpoint,
      name: box.name,
      apiKey: box.api_key || "",
      host: hostOf(box.endpoint),
    }));
}

/**
 * Every owned key in two forms: `endpoint:id` and `code:<code>`.
 *
 * One scan over scenes that carry a stash id — measured at 131k scenes as
 * 2.64MB / 1.19s, against 4.47MB / 12s without the filter.
 */
export function loadOwnedKeys(
  callGQL: (query: string) => Promise<Record<string, unknown>>
): Promise<Record<string, true>> {
  if (memo.owned) return memo.owned;
  const request = callGQL(
    "query{findScenes(scene_filter:{stash_id_endpoint:{modifier:NOT_NULL}},filter:{per_page:-1}){scenes{code stash_ids{endpoint stash_id}}}}"
  ).then((data) => {
    const keys: Record<string, true> = {};
    const block = (data?.findScenes ?? {}) as {
      scenes?: Array<{
        code?: string;
        stash_ids?: Array<{ endpoint?: string; stash_id?: string }>;
      }>;
    };
    for (const scene of block.scenes ?? []) {
      for (const link of scene.stash_ids ?? []) {
        if (link.endpoint && link.stash_id) {
          keys[
            `${String(link.endpoint).toLowerCase()}:${String(link.stash_id).toLowerCase()}`
          ] = true;
        }
      }
      if (scene.code) keys[`code:${scene.code.trim().toLowerCase()}`] = true;
    }
    return keys;
  });
  memo.owned = request;
  request.catch(() => {
    if (memo.owned === request) memo.owned = null;
  });
  return request;
}
