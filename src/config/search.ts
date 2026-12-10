/**
 * The lists' free-text search: a page-layer value in the address.
 *
 *   ?q=word
 *
 * The search belongs to the list on screen, like the sort and the other page
 * filters: switching views drops it. It is never saved to the settings.
 *
 * A source cannot search its own lists, so a searched feed reads stored rows:
 * `searchNeedsCache` says so, and `features/core/data/base` turns that into
 * the read. (The search mode has its own source-side window; that is
 * `catalog.search`, not this page layer.) The toolbar's switch states the lock
 * with the same answer.
 */
import { withParam } from "@/lib/url";

const PARAM = "q";

/** The address's query, trimmed; null when it names none. */
export function searchFromSearch(search: string): string | null {
  try {
    const query = (new URLSearchParams(search || "").get(PARAM) ?? "").trim();
    return query ? query : null;
  } catch {
    // A malformed address names nothing.
    return null;
  }
}

/** `url` with the query written, or the parameter removed when empty. */
export function withSearchParam(url: string, query: string | null): string {
  const text = (query ?? "").trim();
  return withParam(url, PARAM, text ? text : null);
}

/** Whether a view's search needs stored rows (the source cannot search). */
export function searchNeedsCache(view: string, query: string | null): boolean {
  return !!query && (view === "newest" || view === "trending");
}
