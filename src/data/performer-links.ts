/**
 * Box performers resolved against the local library.
 *
 * A box performer is the same person as a local one when the local
 * performer's `stash_ids` contains the box endpoint and that box id. The
 * source filter takes a list of ids (`stash_ids_endpoint`), so a card asks
 * for all of its performers in one query; `createLinkLookup` coalesces the
 * cards that mount together into one more. Matches and misses are cached for
 * the page.
 */
import { sameOriginPath } from "@/lib/url";
import { createStashLinkLookup, stashIdsFilter } from "./link-queue";
import { STATE_FIELD, stateOf, type EntityState } from "./state-field";

export interface LocalPerformer {
  id: string;
  name?: string | null;
  gender?: string | null;
  /** Stash spells it `birthdate`; the dialog speaks the box's `birth_date`. */
  birth_date?: string | null;
  country?: string | null;
  image_path?: string | null;
  /** The plugin's own subscribed/ignored state on the local record. */
  state?: EntityState | null;
}

interface LocalPerformerRow {
  id?: string | number;
  name?: string | null;
  gender?: string | null;
  birthdate?: string | null;
  country?: string | null;
  image_path?: string | null;
  custom_fields?: Record<string, unknown> | null;
  stash_ids?: Array<{
    endpoint?: string | null;
    stash_id?: string | null;
  }> | null;
}

function queryFor(endpoint: string, boxIds: string[]): string {
  const filter = stashIdsFilter(endpoint, boxIds);
  return (
    `query{findPerformers(performer_filter:${filter},` +
    `filter:{per_page:-1}){performers{id name gender birthdate country ` +
    `image_path custom_fields stash_ids{endpoint stash_id}}}}`
  );
}

function localOf(row: LocalPerformerRow): LocalPerformer {
  return {
    id: String(row.id ?? ""),
    name: row.name ?? null,
    gender: row.gender ?? null,
    birth_date: row.birthdate ?? null,
    country: row.country ?? null,
    image_path: sameOriginPath(row.image_path) || null,
    state: stateOf(row.custom_fields?.[STATE_FIELD]),
  };
}

const links = createStashLinkLookup<LocalPerformerRow, LocalPerformer>({
  query: queryFor,
  field: "findPerformers",
  list: "performers",
  localOf,
});

/**
 * The local records for a card's performers, keyed by box id; misses are
 * absent. Lookups made in the same tick share one query, and the answers last
 * for the page.
 */
export const lookupPerformers = links.lookup;
/** Forgets one answer: an import makes an earlier "not in the library" wrong. */
export const forgetPerformerLink = links.forget;
/** Only for tests: the cache is meant to last for the page. */
export const resetPerformerLinks = links.reset;
