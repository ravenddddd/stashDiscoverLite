/**
 * Everything the tab pane renders, in one store.
 *
 * The renderer publishes one view model per pass — toolbar, footer, card page,
 * notice — instead of writing to four separate stores. The components are few
 * and shallow, so a single subscription each is cheaper than the plumbing.
 */
import type { SceneCardView } from "@/features/tab/data/scene-card-view";

export type SortDirection = "ASC" | "DESC";

export interface CardEntry {
  /** endpoint:scene id, the same key multi-select uses. */
  key: string;
  /** The original item; passed back unchanged to the handlers. */
  item: unknown;
  view: SceneCardView;
  selected?: boolean;
}

export interface ToolbarView {
  visible: boolean;
  searchQuery: string;
  sortDir: SortDirection;
  perPage: number;
  zoom: number;
  selecting: boolean;
}

export interface FooterView {
  visible: boolean;
  page: number;
  pageCount: number;
  knownPages: number;
  total: number;
  discovered: number;
  perPage: number;
  ignoredShown: number;
  searching: boolean;
  allLoaded: boolean;
  loadingPage: boolean;
}

export interface CardsView {
  visible: boolean;
  cards: CardEntry[];
  zoom: number;
  revision: number;
}

export interface TabViewState {
  toolbar: ToolbarView;
  footer: FooterView;
  cards: CardsView;
  /** A catalog-read failure, shown as one compact line above the grid. */
  errorText: string;
  /** Bumped on every publish. */
  revision: number;
}

const EMPTY_FOOTER: FooterView = {
  visible: false,
  page: 1,
  pageCount: 1,
  knownPages: 1,
  total: 0,
  discovered: 0,
  perPage: 40,
  ignoredShown: 0,
  searching: false,
  allLoaded: true,
  loadingPage: false,
};

let state: TabViewState = {
  toolbar: {
    visible: false,
    searchQuery: "",
    sortDir: "DESC",
    perPage: 40,
    zoom: 1,
    selecting: false,
  },
  footer: EMPTY_FOOTER,
  cards: { visible: false, cards: [], zoom: 1, revision: 0 },
  errorText: "",
  revision: 0,
};

const listeners = new Set<() => void>();

export function getTabView(): TabViewState {
  return state;
}

export function subscribeTabView(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The renderer's one write per pass. */
export function publishTabView(
  patch: Partial<Omit<TabViewState, "revision">>
): void {
  state = { ...state, ...patch, revision: state.revision + 1 };
  for (const listener of listeners) listener();
}

// ─── Handlers the DOM side still owns ─────────────────────────────────────

export interface TabViewHandlers {
  /** Selection mode opens the toggle; otherwise the modal. */
  onCard(item: unknown, element: Element | null): void;
  onSelectedChanged(item: unknown, selected: boolean, shiftKey: boolean): void;
  renderCover(container: HTMLElement, item: unknown): void;
  afterLayout(): void;
}

let handlers: Partial<TabViewHandlers> = {};

export function setTabViewHandlers(next: Partial<TabViewHandlers>): void {
  handlers = next;
}

export function getTabViewHandlers(): Partial<TabViewHandlers> {
  return handlers;
}
