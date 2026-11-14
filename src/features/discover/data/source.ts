/**
 * Which source the page reads, and the local library lookups it needs.
 *
 * The source is the first enabled entry of the settings' ordered list
 * (`config/source-order.ts`). The local queries are memoised for the session:
 * a refresh or a save invalidates them, because the ownership map is exactly
 * what a save changes.
 */
import type { BoxLike } from "@/config/boxes";
import { hostWithPort } from "@/lib/box-url";
import { firstEnabledSource } from "@/config/source-order";
import { STATE_FIELD } from "@/features/entity/entity-state-api";
import type { Box } from "./box";

export interface Source {
  name?: string;
  endpoint: string;
  apiKey: string;
  host: string;
}

/**
 * The selected box: the first enabled source in the settings' order.
 *
 * The order lives in the `sources` list (schema: `config/source-order.ts`);
 * an install that still only has v20's `preferredBox` migrates to that list
 * on read, so this picks the same box it always did.
 */
export function resolveSource(
  boxes: readonly BoxLike[],
  ymlSettings: Record<string, unknown> | null | undefined,
  preferred?: string | null
): Source | null {
  const pick = firstEnabledSource(boxes, ymlSettings, preferred);
  return pick
    ? {
        name: pick.name,
        endpoint: pick.endpoint,
        apiKey: pick.api_key || "",
        host: hostWithPort(pick.endpoint),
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
  /**
   * The plugin's own state on the local record (`plugin.stashDiscoverLite
   * .state`), read with the snapshot. The "new releases" groups are drawn
   * only for `subscribed` performers; being in the library is not the same
   * question as being followed.
   */
  state?: "subscribed" | "ignored" | null;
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
    "query{findPerformers(filter:{per_page:-1}){performers{id name favorite image_path scene_count image_count gender birthdate country custom_fields stash_ids{endpoint stash_id}}}}"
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
        custom_fields?: Record<string, unknown> | null;
        stash_ids?: Array<{ endpoint?: string; stash_id?: string }>;
      }>;
    };
    for (const performer of block.performers ?? []) {
      for (const link of performer.stash_ids ?? []) {
        const endpoint = String(link.endpoint ?? "").toLowerCase();
        if (!link.stash_id) continue;
        if (wanted && !wanted.has(endpoint)) continue;
        const state = String(performer.custom_fields?.[STATE_FIELD] ?? "");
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
          state: state === "subscribed" || state === "ignored" ? state : null,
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
      host: hostWithPort(box.endpoint),
    }));
}

// Re-exported: this module's callers have always imported it from here.
export type { BoxLike } from "@/config/boxes";
