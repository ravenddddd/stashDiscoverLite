/**
 * Box studios resolved against the local library.
 *
 * Same idea as performer-links and tag-links: a local studio carries the box
 * endpoint and box studio id in `stash_ids`, and the source filter takes a
 * list of ids, so a card's studios are one query and the cards that mount
 * together share it. Matches and misses are cached for the page.
 */
import { callGQL } from "@/api/stash";
import { createLinkLookup } from "./link-queue";

export interface LocalStudio {
  id: string;
  name?: string | null;
}

interface LocalStudioRow {
  id?: string | number;
  name?: string | null;
  stash_ids?: Array<{
    endpoint?: string | null;
    stash_id?: string | null;
  }> | null;
}

function queryFor(endpoint: string, boxIds: string[]): string {
  const filter =
    `{stash_ids_endpoint:{endpoint:${JSON.stringify(endpoint)},` +
    `stash_ids:${JSON.stringify(boxIds)},modifier:EQUALS}}`;
  return (
    `query{findStudios(studio_filter:${filter},filter:{per_page:-1})` +
    `{studios{id name stash_ids{endpoint stash_id}}}}`
  );
}

const links = createLinkLookup<LocalStudio>(async (endpoint, boxIds) => {
  const data = await callGQL<{
    findStudios?: { studios?: LocalStudioRow[] } | null;
  }>(queryFor(endpoint, boxIds));
  // The answer is keyed by the spelling the caller asked with; the local
  // record may carry the same link in another case.
  const wanted = new Map(
    boxIds.map((boxId) => [boxId.trim().toLowerCase(), boxId])
  );
  const endpointKey = endpoint.trim().toLowerCase();
  const out = new Map<string, LocalStudio>();
  for (const row of data?.findStudios?.studios ?? []) {
    const local = { id: String(row.id ?? ""), name: row.name ?? null };
    for (const link of row.stash_ids ?? []) {
      if (
        String(link.endpoint ?? "")
          .trim()
          .toLowerCase() !== endpointKey
      ) {
        continue;
      }
      const boxId = wanted.get(
        String(link.stash_id ?? "")
          .trim()
          .toLowerCase()
      );
      if (boxId) out.set(boxId, local);
    }
  }
  return out;
}, 20);

/**
 * The local records for a card's studio, keyed by box id; misses are absent.
 * Lookups made in the same tick share one query, and the answers last for the
 * page.
 */
export const lookupStudios = links.lookup;
/** Forgets one answer: an import makes an earlier "not in the library" wrong. */
export const forgetStudioLink = links.forget;
/** Only for tests: the cache is meant to last for the page. */
export const resetStudioLinks = links.reset;
