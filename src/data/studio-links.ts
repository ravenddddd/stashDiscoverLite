/**
 * Box studios resolved against the local library.
 *
 * Same idea as performer-links and tag-links: a local studio carries the box
 * endpoint and box studio id in `stash_ids`. The modal and the scene cards ask
 * once per page; matches and misses are cached.
 */
import { callGQL } from "@/api/stash";

export interface LocalStudio {
  id: string;
  name?: string | null;
}

interface LocalStudioRow extends LocalStudio {
  stash_ids?: Array<{
    endpoint?: string | null;
    stash_id?: string | null;
  }> | null;
}

const BATCH = 20;
const cache = new Map<string, LocalStudio | null>();

function key(endpoint: string, boxId: string): string {
  return `${endpoint.trim().toLowerCase()}\n${boxId.trim().toLowerCase()}`;
}

function queryFor(endpoint: string, boxIds: string[]): string {
  const fields = boxIds.map((boxId, index) => {
    const filter =
      `{stash_id_endpoint:{endpoint:${JSON.stringify(endpoint)},` +
      `stash_id:${JSON.stringify(boxId)},modifier:EQUALS}}`;
    return (
      `p${index}: findStudios(studio_filter:${filter},filter:{per_page:1})` +
      `{studios{id name stash_ids{endpoint stash_id}}}`
    );
  });
  return `query{${fields.join(" ")}}`;
}

function matches(
  row: LocalStudioRow,
  endpoint: string,
  boxId: string
): boolean {
  const wanted = key(endpoint, boxId);
  return (row.stash_ids ?? []).some(
    (stash) =>
      key(String(stash.endpoint ?? ""), String(stash.stash_id ?? "")) === wanted
  );
}

/** Forgets one answer: an import makes an earlier "not in the library" wrong. */
export function forgetStudioLink(endpoint: string, boxId: string): void {
  cache.delete(key(endpoint, boxId));
}

export async function lookupStudios(
  endpoint: string,
  boxIds: string[]
): Promise<Map<string, LocalStudio>> {
  const ids = [...new Set(boxIds.filter(Boolean))];
  const missing = ids.filter((boxId) => !cache.has(key(endpoint, boxId)));

  for (let start = 0; start < missing.length; start += BATCH) {
    const batch = missing.slice(start, start + BATCH);
    try {
      const data = await callGQL<
        Record<string, { studios?: LocalStudioRow[] } | null>
      >(queryFor(endpoint, batch));
      for (const [index, boxId] of batch.entries()) {
        const rows = data?.[`p${index}`]?.studios ?? [];
        const match = rows.find((row) => matches(row, endpoint, boxId));
        cache.set(
          key(endpoint, boxId),
          match ? { id: String(match.id), name: match.name ?? null } : null
        );
      }
    } catch {
      // Leave this batch uncached so a later page can try again.
    }
  }

  const out = new Map<string, LocalStudio>();
  for (const boxId of ids) {
    const local = cache.get(key(endpoint, boxId));
    if (local) out.set(boxId, local);
  }
  return out;
}

/** Only for tests: the cache is meant to last for the page. */
export function resetStudioLinks(): void {
  cache.clear();
}
