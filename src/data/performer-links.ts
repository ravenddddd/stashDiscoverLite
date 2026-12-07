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
import { callGQL } from "@/api/stash";
import { createLinkLookup } from "./link-queue";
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
  const filter =
    `{stash_ids_endpoint:{endpoint:${JSON.stringify(endpoint)},` +
    `stash_ids:${JSON.stringify(boxIds)},modifier:EQUALS}}`;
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
    image_path: row.image_path ?? null,
    state: stateOf(row.custom_fields?.[STATE_FIELD]),
  };
}

const links = createLinkLookup<LocalPerformer>(async (endpoint, boxIds) => {
  const data = await callGQL<{
    findPerformers?: { performers?: LocalPerformerRow[] } | null;
  }>(queryFor(endpoint, boxIds));
  // The answer is keyed by the spelling the caller asked with; the local
  // record may carry the same link in another case.
  const wanted = new Map(
    boxIds.map((boxId) => [boxId.trim().toLowerCase(), boxId])
  );
  const endpointKey = endpoint.trim().toLowerCase();
  const out = new Map<string, LocalPerformer>();
  for (const row of data?.findPerformers?.performers ?? []) {
    const local = localOf(row);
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
