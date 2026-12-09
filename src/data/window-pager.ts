/**
 * The pager's numbers, from one read's window.
 *
 * Every list — the injected tab, the Discover feeds and the entity pages —
 * shows the same three figures: the reach the index names, the pages the
 * pager draws and the pages a jump may open. They all come from the window a
 * read answered (`matched` / `reach`), with an optional boundary the page
 * learned from a read past the end. This is the only place that divides by
 * the page size.
 */
export interface WindowNumbers {
  /** Rows the read's filters leave in what the list can serve now. */
  matched: number;
  /** The furthest row the list can serve. */
  reach: number;
}

export interface PagerWindow {
  /** The reach the index names: `reach`, capped by a learned boundary. */
  total: number;
  /** The pages the pager draws. */
  pages: number;
  /** The pages a jump may open; "next" may walk past them. */
  jumpPages: number;
}

function toInt(value: unknown): number {
  const number = Math.trunc(Number(value));
  return Number.isFinite(number) && number > 0 ? number : 0;
}

export function pagerFromWindow(
  window: WindowNumbers | null | undefined,
  perPage: number,
  ceiling?: number | null
): PagerWindow {
  const size = perPage > 0 ? perPage : 1;
  const matched = toInt(window?.matched);
  const reach = toInt(window?.reach);
  const bound = ceiling == null ? reach : Math.min(reach, toInt(ceiling));
  return {
    total: bound,
    pages: Math.max(1, Math.ceil(bound / size)),
    jumpPages: Math.max(1, Math.ceil(matched / size)),
  };
}
