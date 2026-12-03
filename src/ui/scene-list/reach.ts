/**
 * How far a list's pager may reach.
 *
 * A list knows its own count; a stream also knows how many source pages it
 * has stored and whether they cover the source's list, and a read past the
 * end has proved where the list really stops. The three surfaces — the feed,
 * the entity pages and the injected tab — used to derive "last page" from
 * their own mix of those numbers; this is the one rule they share.
 */
export interface PageReachInput {
  /** The rows the list's own filters matched right now. */
  matched: number;
  /** The list is answerable whole (a store read, or the stored pages cover
   * the source's list): nothing is waiting behind a source walk. */
  whole?: boolean;
  /**
   * The most rows the view will ever hold, when it caps what it stores. A
   * list that has not met its whole source may still be reachable up to this
   * cap; the rows on screen must stay drawable regardless.
   */
  cap?: number;
  /** Where a read past the end proved the list stops. */
  ceiling?: number | null;
  perPage: number;
}

export interface PageReach {
  /** What the index and the pager's page count read. */
  total: number;
  /** The pages a jump may open; "next" may walk past them. */
  pages: number;
  /** The pages the rows known right now can answer. */
  jumpPages: number;
}

export function pageReach(input: PageReachInput): PageReach {
  const size = input.perPage > 0 ? input.perPage : 1;
  const matched = Math.max(0, Math.trunc(input.matched) || 0);
  const cap = Math.max(0, Math.trunc(input.cap ?? 0) || 0);
  let total = input.whole ? matched : Math.max(cap, matched);
  // A read that came back empty is the last word on where the list ends.
  const ceiling = Math.max(0, Math.trunc(input.ceiling ?? 0) || 0);
  if (ceiling > 0) total = Math.min(total, ceiling);
  return {
    total,
    pages: Math.max(1, Math.ceil(total / size)),
    jumpPages: Math.max(1, Math.ceil(matched / size)),
  };
}
