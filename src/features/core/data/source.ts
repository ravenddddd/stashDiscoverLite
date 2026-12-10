/**
 * Which source the page reads, and the local library lookups it needs.
 *
 * The source is the first enabled entry of the settings' ordered list
 * (`config/source-order.ts`). The local queries are memoised for the session;
 * a manual refresh drops them, because a library change is invisible to the
 * plugin and that is exactly what the reader is asking to see.
 */
import type { StashBox } from "@/data/source-rows";
import { hostWithPort } from "@/lib/box-url";
import { firstEnabledSource } from "@/config/source-order";
import { linkedPerformers } from "@/api/performers";

export interface Source {
  name?: string;
  endpoint: string;
  host: string;
}

/**
 * The selected box: the first enabled source in the settings' order.
 *
 * The order lives in the `sources` list (see `config/source-order.ts`); the
 * caller's own pick, when it names one, moves that source to the front for
 * this read.
 */
export function resolveSource(
  boxes: readonly StashBox[],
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

/** The links may have moved: the next read asks Stash again. */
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
