/**
 * Whether a page ends a target's walk.
 *
 * Three ways to finish: the page came back short (the source has no more), every
 * id on it was already in the catalog (an incremental pass reached the known
 * part), or a `recent` walk crossed the date window. Stopping on a fully-known
 * page is what keeps a daily sync to one request per performer instead of a
 * full filmography crawl.
 */

export interface SyncPagePlanInput {
  sceneCount: number;
  /** How many of those rows already existed before the upsert. */
  knownCount: number;
  /** Undefined when the source does not report it; the short page is enough. */
  hasMore?: boolean;
  perPage: number;
  page: number;
  /** A `recent` page crossed the window boundary. */
  windowDone?: boolean;
}

export interface SyncPagePlan {
  done: boolean;
  /** The page to request next; 1 once the target is finished. */
  nextCursor: number;
  /** True when the whole target was walked, not stopped at a known page. */
  full: boolean;
}

export function planAfterPage(input: SyncPagePlanInput): SyncPagePlan {
  const shortPage = input.sceneCount < input.perPage;
  const allKnown = input.sceneCount > 0 && input.knownCount >= input.sceneCount;
  const done =
    input.sceneCount === 0 ||
    input.hasMore === false ||
    shortPage ||
    allKnown ||
    input.windowDone === true;

  return {
    done,
    nextCursor: done ? 1 : input.page + 1,
    full: done && !allKnown,
  };
}
