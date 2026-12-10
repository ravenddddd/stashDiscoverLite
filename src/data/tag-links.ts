/**
 * Box tags resolved against the local library.
 *
 * Same idea as performer-links: a local tag carries the box endpoint and box
 * tag id in `stash_ids`, and the source filter takes a list of ids, so a
 * card's tags are one query and the cards that mount together share it.
 * Matches and misses are cached for the page.
 */
import { createStashLinkLookup, stashIdsFilter } from "./link-queue";
import { STATE_FIELD, stateOf, type EntityState } from "./state-field";

export interface LocalTag {
  id: string;
  name?: string | null;
  /** The plugin's own subscribed/ignored state on the local record. */
  state?: EntityState | null;
}

interface LocalTagRow {
  id?: string | number;
  name?: string | null;
  custom_fields?: Record<string, unknown> | null;
  stash_ids?: Array<{
    endpoint?: string | null;
    stash_id?: string | null;
  }> | null;
}

function queryFor(endpoint: string, boxIds: string[]): string {
  const filter = stashIdsFilter(endpoint, boxIds);
  return (
    `query{findTags(tag_filter:${filter},filter:{per_page:-1})` +
    `{tags{id name custom_fields stash_ids{endpoint stash_id}}}}`
  );
}

function localOf(row: LocalTagRow): LocalTag {
  return {
    id: String(row.id ?? ""),
    name: row.name ?? null,
    state: stateOf(row.custom_fields?.[STATE_FIELD]),
  };
}

const links = createStashLinkLookup<LocalTagRow, LocalTag>({
  query: queryFor,
  field: "findTags",
  list: "tags",
  localOf,
});

/**
 * The local records for a card's tags, keyed by box id; misses are absent.
 * Lookups made in the same tick share one query, and the answers last for the
 * page.
 */
export const lookupTags = links.lookup;
/** Forgets one answer: an import makes an earlier "not in the library" wrong. */
export const forgetTagLink = links.forget;
/** Only for tests: the cache is meant to last for the page. */
export const resetTagLinks = links.reset;
