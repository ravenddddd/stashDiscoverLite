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

interface Pending<T> {
  endpoint: string;
  boxId: string;
  key: string;
  resolvers: Array<(value: T | null) => void>;
}

export interface LinkLookup<T> {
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
  let timer: ReturnType<typeof setTimeout> | null = null;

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
            const local = found.get(entry.boxId) ?? null;
            cache.set(entry.key, local);
            for (const resolve of entry.resolvers) resolve(local);
          }
        } catch {
          // Leave the ids uncached: a later card can try again, and the
          // caller still gets its (empty) answer now.
          for (const entry of part) {
            for (const resolve of entry.resolvers) resolve(null);
          }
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
    cache.delete(keyOf(endpoint, boxId));
  }

  function reset(): void {
    cache.clear();
    pending.clear();
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  return { lookup, forget, reset };
}
