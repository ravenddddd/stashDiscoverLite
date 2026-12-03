/**
 * Everything the tab pane renders, in one store.
 *
 * The renderer publishes one view model per pass — toolbar, footer, card page,
 * notice — instead of writing to four separate stores. Components subscribe to
 * the slice they draw, so a toolbar change does not re-render the grid.
 */
import { create } from "zustand";
import type { SceneStateFilter } from "@/config/scene-state";
import type { SortKey } from "@/config/sort";
import type { EntitySource } from "@/config/source-order";
import type { SceneCardView } from "@/ui/scene-card-view";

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
  sortKey: SortKey;
  sortDir: SortDirection;
  perPage: number;
  zoom: number;
  selecting: boolean;
  /** The whole list is stored: search and sort are unlocked. */
  /** The stored pages cover the source's list (the cache switch says so). */
  complete: boolean;
  /** "Released only" is on: scenes that are not out yet are hidden. */
  releasedOnly: boolean;
  /** Cache-only: the list reads the stored rows and no source. */
  cacheOnly: boolean;
  /** The tri-state scene filter: normal, wanted or ignored. */
  sceneState: SceneStateFilter;
  /** The sources this entity is linked to, when there is a choice. */
  sourceOptions: EntitySource[];
  /** The source the tab is reading now. */
  sourceEndpoint: string;
}

export interface FooterView {
  visible: boolean;
  page: number;
  knownPages: number;
  total: number;
  perPage: number;
  /** Rows the stored source pages hold, against the list's size. */
  cached: number;
  /** The stored pages cover the whole list. */
  complete: boolean;
  /** When the head was last confirmed against the source. */
  confirmedAt: number;
  /** A page read is in flight: the wait is worth one quiet word. */
  loading: boolean;
  /** The fresh read behind the quick first paint is running. */
  refreshing: boolean;
  /** That read failed: the rows stay, and the status line offers the retry. */
  failed: boolean;
  /** The ownership mirror could not be read: the total is a lower bound. */
  ownedUnreadable: boolean;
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
  /**
   * Why the tab has nothing to ask for — no stash-box link, or no enabled
   * source that carries the entity. Drawn as a centered note; empty when
   * there is something to show.
   */
  sourceNotice: string;
  /** The sentence under that title: what to do about it. */
  sourceNoticeHint: string;
  /** Bumped on every publish. */
  revision: number;
}

interface TabViewStore extends TabViewState {
  /** The renderer's one write per pass. */
  publish(patch: Partial<Omit<TabViewState, "revision">>): void;
}

const EMPTY_FOOTER: FooterView = {
  visible: false,
  page: 1,
  knownPages: 1,
  total: 0,
  perPage: 40,
  cached: 0,
  complete: false,
  confirmedAt: 0,
  loading: false,
  refreshing: false,
  failed: false,
  ownedUnreadable: false,
};

export const useTabView = create<TabViewStore>((set) => ({
  toolbar: {
    visible: false,
    searchQuery: "",
    sortKey: "date",
    sortDir: "DESC",
    perPage: 40,
    zoom: 1,
    selecting: false,
    complete: false,
    releasedOnly: true,
    cacheOnly: false,
    sceneState: "normal",
    sourceOptions: [],
    sourceEndpoint: "",
  },
  footer: EMPTY_FOOTER,
  cards: { visible: false, cards: [], zoom: 1, revision: 0 },
  errorText: "",
  sourceNotice: "",
  sourceNoticeHint: "",
  revision: 0,

  publish(patch) {
    set((state) => ({ ...state, ...patch, revision: state.revision + 1 }));
  },
}));

/** The whole state, for code that is not a component. */
export function getTabView(): TabViewState {
  return useTabView.getState();
}

export const subscribeTabView = useTabView.subscribe;

/** Named for the renderer: one call publishes one pass. */
export function publishTabView(
  patch: Partial<Omit<TabViewState, "revision">>
): void {
  useTabView.getState().publish(patch);
}

// ─── Handlers the DOM side still owns ─────────────────────────────────────

export interface TabViewHandlers {
  /** Selection mode opens the toggle; otherwise the modal. */
  onCard(item: unknown, element: Element | null): void;
  onSelectedChanged(item: unknown, selected: boolean, shiftKey: boolean): void;
}

let handlers: Partial<TabViewHandlers> = {};

export function setTabViewHandlers(next: Partial<TabViewHandlers>): void {
  handlers = next;
}

export function getTabViewHandlers(): Partial<TabViewHandlers> {
  return handlers;
}
