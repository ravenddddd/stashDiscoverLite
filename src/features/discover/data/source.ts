/**
 * Which source the page reads, and the local library lookups it needs.
 *
 * The source is the first enabled entry of the settings' ordered list
 * (`config/source-order.ts`). The local queries are memoised for the session:
 * a refresh or a save invalidates them, because the ownership map is exactly
 * what a save changes.
 */
import type { BoxLike } from "@/data/source-rows";
import { hostWithPort } from "@/lib/box-url";
import { firstEnabledSource } from "@/config/source-order";
import { linkedPerformers } from "@/api/performers";
import type { Box } from "./box";

export interface Source {
  name?: string;
  endpoint: string;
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
  /** The local performer's scene count, for the card's count row. */
  sceneCount?: number;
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

/** Local performers linked to this source. */
interface LocalMemo {
  linked: Record<string, Promise<LinkedPerformer[]> | null>;
}

let memo: LocalMemo = { linked: {} };

/** A save changes the library's links: the next read asks again. */
export function invalidateLocalMemos(): void {
  memo = { linked: {} };
}

/**
 * Performers in the library that carry one of these sources' stash ids.
 *
 * `null` means every link the library holds, which is what the mixed feed
 * needs: a performer linked to the source whose scene the feed is showing has
 * to be found, whichever source that is. A list means "only these" — trending
 * still answers for one source. The rows come from one plugin-process read
 * (`performers.linked`); the memo makes the several callers share it for the
 * session.
 */
export function loadLinkedPerformers(
  endpoints: readonly string[] | null
): Promise<LinkedPerformer[]> {
  const key =
    endpoints === null
      ? "*"
      : [...endpoints]
          .map((endpoint) => endpoint.toLowerCase())
          .sort()
          .join("|");
  const cached = memo.linked[key];
  if (cached) return cached;
  const request = linkedPerformers(endpoints).then((rows) =>
    rows.map((row) => ({
      localId: row.local_id,
      stashId: row.stash_id,
      endpoint: row.endpoint,
      name: row.name,
      image: row.image,
      favorite: row.favorite,
      sceneCount: row.scene_count,
      gender: row.gender,
      birthDate: row.birth_date,
      country: row.country,
      state: row.state,
    }))
  );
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
      host: hostWithPort(box.endpoint),
    }));
}

// Re-exported: this module's callers have always imported it from here.
export type { BoxLike } from "@/data/source-rows";
