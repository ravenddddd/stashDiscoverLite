/**
 * Box tags resolved against the local library.
 *
 * Same idea as performer-links: a local tag carries the box endpoint and box
 * tag id in `stash_ids`. Tags are more numerous than performers, so the
 * aliased query is sent in batches of twenty; matches and misses are cached
 * for the page.
 */
import { callGQL } from "@/api/stash";
import { STATE_FIELD, stateOf, type EntityState } from "./state-field";

export interface LocalTag {
  id: string;
  name?: string | null;
  /** The plugin's own subscribed/ignored state on the local record. */
  state?: EntityState | null;
}

interface LocalTagRow extends LocalTag {
  custom_fields?: Record<string, unknown> | null;
  stash_ids?: Array<{
    endpoint?: string | null;
    stash_id?: string | null;
  }> | null;
}

const BATCH = 20;
const cache = new Map<string, LocalTag | null>();

function key(endpoint: string, boxId: string): string {
  return `${endpoint.trim().toLowerCase()}\n${boxId.trim().toLowerCase()}`;
}

function queryFor(endpoint: string, boxIds: string[]): string {
  const fields = boxIds.map((boxId, index) => {
    const filter =
      `{stash_id_endpoint:{endpoint:${JSON.stringify(endpoint)},` +
      `stash_id:${JSON.stringify(boxId)},modifier:EQUALS}}`;
    return (
      `p${index}: findTags(tag_filter:${filter},filter:{per_page:1})` +
      `{tags{id name custom_fields stash_ids{endpoint stash_id}}}`
    );
  });
  return `query{${fields.join(" ")}}`;
}

function matches(row: LocalTagRow, endpoint: string, boxId: string): boolean {
  const wanted = key(endpoint, boxId);
  return (row.stash_ids ?? []).some(
    (stash) =>
      key(String(stash.endpoint ?? ""), String(stash.stash_id ?? "")) === wanted
  );
}

/** Forgets one answer: an import makes an earlier "not in the library" wrong. */
export function forgetTagLink(endpoint: string, boxId: string): void {
  cache.delete(key(endpoint, boxId));
}

export async function lookupTags(
  endpoint: string,
  boxIds: string[]
): Promise<Map<string, LocalTag>> {
  const ids = [...new Set(boxIds.filter(Boolean))];
  const missing = ids.filter((boxId) => !cache.has(key(endpoint, boxId)));

  for (let start = 0; start < missing.length; start += BATCH) {
    const batch = missing.slice(start, start + BATCH);
    try {
      const data = await callGQL<
        Record<string, { tags?: LocalTagRow[] } | null>
      >(queryFor(endpoint, batch));
      for (const [index, boxId] of batch.entries()) {
        const rows = data?.[`p${index}`]?.tags ?? [];
        const match = rows.find((row) => matches(row, endpoint, boxId));
        cache.set(
          key(endpoint, boxId),
          match
            ? {
                id: String(match.id),
                name: match.name ?? null,
                state: stateOf(match.custom_fields?.[STATE_FIELD]),
              }
            : null
        );
      }
    } catch {
      // Leave this batch uncached so a later modal can try again.
    }
  }

  const out = new Map<string, LocalTag>();
  for (const boxId of ids) {
    const local = cache.get(key(endpoint, boxId));
    if (local) out.set(boxId, local);
  }
  return out;
}

/** Only for tests: the cache is meant to last for the page. */
export function resetTagLinks(): void {
  cache.clear();
}
