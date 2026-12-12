/**
 * One batched lookup for a page of cards.
 *
 * Every card's popover resolves its source entities against the library when
 * it mounts, and a page mounts dozens at once. Asking one aliased
 * `findPerformers` (or `findTags`) per id meant a scene with twenty
 * performers sent twenty subqueries, and forty cards sent eighty requests
 * before anything was drawn.
 *
 * This queue coalesces every lookup made in the same tick into one query per
 * endpoint - the source filters take a list of stash ids - and keeps the
 * page's answers, matches and misses alike. A lookup already in flight is
 * shared rather than repeated.
 */

import { callGQL } from "@/api/stash";

interface Pending<T> {
  endpoint: string;
  boxId: string;
  key: string;
  /** The key's generation at enqueue. */
  generation: number;
  resolvers: Array<(value: T | null) => void>;
}

interface LinkLookup<T> {
  /** The matching local records, keyed by box id; misses are absent. */
  lookup(endpoint: string, boxIds: string[]): Promise<Map<string, T>>;
  /** Forget one answer: an import makes an earlier miss wrong. */
  forget(endpoint: string, boxId: string): void;
  /** Forget every answer and drop the queue (tests and a full reset). */
  reset(): void;
}

function keyOf(endpoint: string, boxId: string): string {
  return `${endpoint.trim().toLowerCase()}\n${boxId.trim().toLowerCase()}`;
}

export function createLinkLookup<T>(
  fetchBatch: (endpoint: string, boxIds: string[]) => Promise<Map<string, T>>,
  chunkSize = 100
): LinkLookup<T> {
  const cache = new Map<string, T | null>();
  const pending = new Map<string, Pending<T>>();
  // A forget bumps its key's generation, so a request already in flight
  // cannot cache the answer it was asked for before the import.
  const generations = new Map<string, number>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  function generationOf(key: string): number {
    return generations.get(key) ?? 0;
  }

  function settle(entry: Pending<T>, value: T | null): void {
    for (const resolve of entry.resolvers) resolve(value);
  }

  async function flush(): Promise<void> {
    timer = null;
    const batch = [...pending.values()];
    pending.clear();
    const byEndpoint = new Map<string, Pending<T>[]>();
    for (const entry of batch) {
      const list = byEndpoint.get(entry.endpoint) ?? [];
      list.push(entry);
      byEndpoint.set(entry.endpoint, list);
    }
    for (const [endpoint, entries] of byEndpoint) {
      for (let start = 0; start < entries.length; start += chunkSize) {
        const part = entries.slice(start, start + chunkSize);
        try {
          const found = await fetchBatch(
            endpoint,
            part.map((entry) => entry.boxId)
          );
          for (const entry of part) {
            if (generationOf(entry.key) !== entry.generation) {
              // Forgotten while in flight: this answer predates the import.
              settle(entry, null);
              continue;
            }
            const local = found.get(entry.boxId) ?? null;
            cache.set(entry.key, local);
            settle(entry, local);
          }
        } catch {
          // Leave the ids uncached: a later card can try again, and the
          // caller still gets its (empty) answer now.
          for (const entry of part) settle(entry, null);
        }
      }
    }
  }

  function schedule(): void {
    if (timer !== null) return;
    timer = setTimeout(() => {
      void flush();
    }, 0);
  }

  function enqueue(
    endpoint: string,
    boxId: string,
    key: string
  ): Promise<T | null> {
    const waiting = pending.get(key);
    if (waiting) {
      return new Promise((resolve) => waiting.resolvers.push(resolve));
    }
    return new Promise((resolve) => {
      pending.set(key, {
        endpoint,
        boxId,
        key,
        generation: generationOf(key),
        resolvers: [resolve],
      });
      schedule();
    });
  }

  async function lookup(
    endpoint: string,
    boxIds: string[]
  ): Promise<Map<string, T>> {
    const wanted = [...new Set(boxIds.filter(Boolean))];
    const out = new Map<string, T>();
    const missing: string[] = [];
    for (const boxId of wanted) {
      const key = keyOf(endpoint, boxId);
      if (cache.has(key)) {
        const local = cache.get(key);
        if (local) out.set(boxId, local);
      } else {
        missing.push(boxId);
      }
    }
    if (missing.length) {
      const values = await Promise.all(
        missing.map((boxId) => enqueue(endpoint, boxId, keyOf(endpoint, boxId)))
      );
      missing.forEach((boxId, index) => {
        const local = values[index];
        if (local) out.set(boxId, local);
      });
    }
    return out;
  }

  function forget(endpoint: string, boxId: string): void {
    const key = keyOf(endpoint, boxId);
    cache.delete(key);
    generations.set(key, generationOf(key) + 1);
    // Answer a still-queued lookup now, so the next call asks again instead
    // of joining a query that was sent before the import.
    const waiting = pending.get(key);
    if (waiting) {
      pending.delete(key);
      settle(waiting, null);
    }
  }

  function reset(): void {
    cache.clear();
    generations.clear();
    pending.clear();
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  return { lookup, forget, reset };
}

/** The filter every stash-id lookup sends: one endpoint and the ids to match. */
export function stashIdsFilter(endpoint: string, boxIds: string[]): string {
  return (
    `{stash_ids_endpoint:{endpoint:${JSON.stringify(endpoint)},` +
    `stash_ids:${JSON.stringify(boxIds)},modifier:EQUALS}}`
  );
}

/** The link fields a local row carries, however the entity spells the rest. */
interface StashLinkRow {
  stash_ids?: Array<{
    endpoint?: string | null;
    stash_id?: string | null;
  }> | null;
}

/** Rows keyed by the box id the caller asked with, matching case-insensitively. */
function matchLinks<Row extends StashLinkRow, Local>(
  rows: readonly Row[],
  endpoint: string,
  boxIds: readonly string[],
  localOf: (row: Row) => Local
): Map<string, Local> {
  const wanted = new Map(
    boxIds.map((boxId) => [boxId.trim().toLowerCase(), boxId])
  );
  const endpointKey = endpoint.trim().toLowerCase();
  const out = new Map<string, Local>();
  for (const row of rows) {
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
}

/**
 * One entity kind's stash-id lookups: the query and its row fields, plugged
 * into the queue above.
 *
 * `field`/`list` name where the answer nests its rows (`findPerformers` →
 * `performers`); `localOf` maps a row to the local record the cards read.
 */
export function createStashLinkLookup<
  Row extends StashLinkRow,
  Local,
>(options: {
  query(endpoint: string, boxIds: string[]): string;
  field: string;
  list: string;
  localOf(row: Row): Local;
  chunkSize?: number;
}): LinkLookup<Local> {
  return createLinkLookup<Local>(async (endpoint, boxIds) => {
    const data = await callGQL<
      Record<string, Record<string, Row[]> | null | undefined>
    >(options.query(endpoint, boxIds));
    const rows = data?.[options.field]?.[options.list] ?? [];
    return matchLinks(rows, endpoint, boxIds, options.localOf);
  }, options.chunkSize);
}
