/**
 * Box performers resolved against the local library.
 *
 * A box performer is the same person as a local one when the local
 * performer's `stash_ids` contains the box endpoint and that box id. One
 * aliased query answers for all performers a scene shows; matches and misses
 * are cached for the page so reopening a modal does not ask again.
 */
import { callGQL } from "@/api/stash";
import { STATE_FIELD, stateOf, type EntityState } from "./state-field";

export interface LocalPerformer {
  id: string;
  name?: string | null;
  gender?: string | null;
  /** Stash spells it `birthdate`; the modal speaks the box's `birth_date`. */
  birth_date?: string | null;
  country?: string | null;
  image_path?: string | null;
  /** The plugin's own subscribed/ignored state on the local record. */
  state?: EntityState | null;
}

interface LocalPerformerRow extends LocalPerformer {
  birthdate?: string | null;
  custom_fields?: Record<string, unknown> | null;
  stash_ids?: Array<{
    endpoint?: string | null;
    stash_id?: string | null;
  }> | null;
}

const cache = new Map<string, LocalPerformer | null>();

function key(endpoint: string, boxId: string): string {
  return `${endpoint.trim().toLowerCase()}\n${boxId.trim().toLowerCase()}`;
}

function queryFor(endpoint: string, boxIds: string[]): string {
  const fields = boxIds.map((boxId, index) => {
    // The modifier is an enum, so the filter cannot be JSON-stringified.
    const filter =
      `{stash_id_endpoint:{endpoint:${JSON.stringify(endpoint)},` +
      `stash_id:${JSON.stringify(boxId)},modifier:EQUALS}}`;
    return (
      `p${index}: findPerformers(performer_filter:${filter},` +
      `filter:{per_page:1}){performers{id name gender birthdate country ` +
      `image_path custom_fields stash_ids{endpoint stash_id}}}`
    );
  });
  return `query{${fields.join(" ")}}`;
}

function matches(row: LocalPerformerRow, endpoint: string, boxId: string) {
  const wanted = key(endpoint, boxId);
  return (row.stash_ids ?? []).some(
    (stash) =>
      key(String(stash.endpoint ?? ""), String(stash.stash_id ?? "")) === wanted
  );
}

/** Forgets one answer: an import makes an earlier "not in the library" wrong. */
export function forgetPerformerLink(endpoint: string, boxId: string): void {
  cache.delete(key(endpoint, boxId));
}

export async function lookupPerformers(
  endpoint: string,
  boxIds: string[]
): Promise<Map<string, LocalPerformer>> {
  const ids = [...new Set(boxIds.filter(Boolean))];
  const missing = ids.filter((boxId) => !cache.has(key(endpoint, boxId)));

  if (missing.length) {
    try {
      const data = await callGQL<
        Record<string, { performers?: LocalPerformerRow[] } | null>
      >(queryFor(endpoint, missing));
      for (const [index, boxId] of missing.entries()) {
        const rows = data?.[`p${index}`]?.performers ?? [];
        const match = rows.find((row) => matches(row, endpoint, boxId));
        cache.set(
          key(endpoint, boxId),
          match
            ? {
                id: String(match.id),
                name: match.name ?? null,
                gender: match.gender ?? null,
                birth_date: match.birthdate ?? null,
                country: match.country ?? null,
                image_path: match.image_path ?? null,
                state: stateOf(match.custom_fields?.[STATE_FIELD]),
              }
            : null
        );
      }
    } catch {
      // The cards keep the box's own data and links when the lookup fails.
    }
  }

  const out = new Map<string, LocalPerformer>();
  for (const boxId of ids) {
    const local = cache.get(key(endpoint, boxId));
    if (local) out.set(boxId, local);
  }
  return out;
}

/** Only for tests: the cache is meant to last for the page. */
export function resetPerformerLinks(): void {
  cache.clear();
}
