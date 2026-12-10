/**
 * Box studios resolved against the local library.
 *
 * Same idea as performer-links and tag-links: a local studio carries the box
 * endpoint and box studio id in `stash_ids`, and the source filter takes a
 * list of ids, so a card's studios are one query and the cards that mount
 * together share it. Matches and misses are cached for the page.
 */
import { createStashLinkLookup, stashIdsFilter } from "./link-queue";

interface LocalStudio {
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
  const filter = stashIdsFilter(endpoint, boxIds);
  return (
    `query{findStudios(studio_filter:${filter},filter:{per_page:-1})` +
    `{studios{id name stash_ids{endpoint stash_id}}}}`
  );
}

function localOf(row: LocalStudioRow): LocalStudio {
  return { id: String(row.id ?? ""), name: row.name ?? null };
}

const links = createStashLinkLookup<LocalStudioRow, LocalStudio>({
  query: queryFor,
  field: "findStudios",
  list: "studios",
  localOf,
  chunkSize: 20,
});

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
