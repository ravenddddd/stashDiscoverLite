/**
 * The filter toolbar's state, mirrored for React.
 *
 * The DOM renderer still owns the data and the handlers; this slice carries the
 * values the controls render from and routes every interaction back through one
 * handler bag. That keeps `changeSort`, `changePerPage` and the selection
 * routines in exactly one place.
 */

export type DisplayMode = "grid" | "list";
export type SortDirection = "ASC" | "DESC";

export interface TabControlsState {
  visible: boolean;
  searchQuery: string;
  sortDir: SortDirection;
  perPage: number;
  displayMode: DisplayMode;
  zoom: number;
  selecting: boolean;
}

export interface TabControlHandlers {
  onSearch(query: string): void;
  onSortDirection(direction: SortDirection): void;
  onPerPage(perPage: number): void;
  onToggleSelect(): void;
  onRefresh(): void;
  onDisplayMode(mode: DisplayMode): void;
  onZoom(zoom: number): void;
  /** Fills a React-owned slot with the existing selection bar DOM. */
  renderSelectionBar(container: HTMLElement): void;
}

const INITIAL: TabControlsState = {
  visible: false,
  searchQuery: "",
  sortDir: "DESC",
  perPage: 40,
  displayMode: "grid",
  zoom: 1,
  selecting: false,
};

let state: TabControlsState = INITIAL;
const listeners = new Set<() => void>();
let handlers: Partial<TabControlHandlers> = {};

export function getTabControls(): TabControlsState {
  return state;
}

export function subscribeTabControls(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setTabControlHandlers(next: Partial<TabControlHandlers>): void {
  handlers = { ...handlers, ...next };
}

export function getTabControlHandlers(): Partial<TabControlHandlers> {
  return handlers;
}

export function updateTabControls(patch: Partial<TabControlsState>): void {
  const next: TabControlsState = { ...state, ...patch };
  if (
    next.visible === state.visible &&
    next.searchQuery === state.searchQuery &&
    next.sortDir === state.sortDir &&
    next.perPage === state.perPage &&
    next.displayMode === state.displayMode &&
    next.zoom === state.zoom &&
    next.selecting === state.selecting
  ) {
    return;
  }
  state = next;
  for (const listener of listeners) listener();
}
