/**
 * The result count and pagination, as a React slice.
 *
 * The DOM renderer still computes the filtered list and the page slice; it
 * publishes the numbers here, and the footer component renders them below the
 * grid. Page clicks go back through one registered handler so `goToPage` stays
 * the only place that knows how to fetch another source page.
 */

export interface TabFooterState {
  visible: boolean;
  page: number;
  pageCount: number;
  knownPages: number;
  perPage: number;
  total: number;
  discovered: number;
  ignoredShown: number;
  searching: boolean;
  allLoaded: boolean;
  loadingPage: boolean;
}

const INITIAL: TabFooterState = {
  visible: false,
  page: 1,
  pageCount: 1,
  knownPages: 1,
  perPage: 40,
  total: 0,
  discovered: 0,
  ignoredShown: 0,
  searching: false,
  allLoaded: false,
  loadingPage: false,
};

let state: TabFooterState = INITIAL;
const listeners = new Set<() => void>();
let pageHandler: (page: number) => void = () => {};

export function getTabFooter(): TabFooterState {
  return state;
}

export function subscribeTabFooter(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setTabFooterHandler(handler: (page: number) => void): void {
  pageHandler = handler;
}

export function requestTabFooterPage(page: number): void {
  pageHandler(page);
}

export function updateTabFooter(patch: Partial<TabFooterState>): void {
  const next: TabFooterState = { ...state, ...patch };
  if (
    next.visible === state.visible &&
    next.page === state.page &&
    next.pageCount === state.pageCount &&
    next.knownPages === state.knownPages &&
    next.perPage === state.perPage &&
    next.total === state.total &&
    next.discovered === state.discovered &&
    next.ignoredShown === state.ignoredShown &&
    next.searching === state.searching &&
    next.allLoaded === state.allLoaded &&
    next.loadingPage === state.loadingPage
  ) {
    return;
  }
  state = next;
  for (const listener of listeners) listener();
}
