import { create } from "zustand";
import type { StashBox } from "@/data/source-rows";
import type { EntityType } from "../route";
import type { SceneStateFilter } from "@/config/scene-state";
import type { SortKey } from "@/config/sort";
import type { EntitySource } from "@/config/source-order";
import type { EntityWorkItem } from "@/data/entity-works";
import type { CatalogWindow } from "@/api/catalog";

/**
 * The performer/studio tab's state, and its one source of truth.
 *
 * The same object serves both halves: non-React code reads and writes it
 * through `sessionState`, and every write lands in a zustand store so the
 * React tree redraws from the same numbers instead of a copy published on
 * every render pass. A field is reset when the entity changes, not when the
 * tab re-renders — the tab is re-created on navigation, and re-reading would
 * lose the page state.
 */

/** The most rows one stream read asks for; the backend clamps to this. */
export const MAX_PAGE_SIZE = 500;

export type { EntityType };

export type SortDirection = "ASC" | "DESC";
export type ViewState = "" | "loading" | "content" | "empty" | "fatal";

export interface SessionState {
  // identity
  performerId: string | null;
  entityType: EntityType;
  /** Bumped when the entity or source changes; a page read checks it. */
  loadGeneration: number;
  // loading
  loadError: string;
  viewState: ViewState;
  loadInitiated: boolean;
  // view
  perPage: number;
  currentPage: number;
  /** The list's sort key (config/sort), a page layer from the address. */
  sortKey: SortKey;
  sortDir: SortDirection;
  /** The shuffle seed, when the sort is `random`; 0 otherwise. */
  sortSeed: number;
  /** A page the address asked for, applied once the first read answers. */
  pendingPage: number | null;
  /** The Discover tab is the pane on screen: only then does it own the URL. */
  tabActive: boolean;
  zoom: number;
  searchQuery: string;
  /**
   * The list's whole filter, as the address's `c=` entries: the dialog's
   * criteria plus the release window, the scene state and the cache scope
   * (the same shape the Discover scenes lists send).
   */
  criteria: string[];
  /**
   * The scene state the criteria name (normal, wanted, ignored), or null
   * when the list applies no state filter and every state shows.
   */
  sceneState: SceneStateFilter | null;
  /** The criteria hold a shape the state button cannot draw. */
  sceneStateFrozen: boolean;
  /** Hide scenes that are not released yet (the toolbar toggle). */
  releasedOnly: boolean;
  /** The criteria hold a shape the released switch cannot draw. */
  releasedFrozen: boolean;
  /** The list includes scenes the library already owns. */
  includeOwned: boolean;
  /** The criteria hold a shape the owned switch cannot draw. */
  ownedFrozen: boolean;
  // sources
  queryBoxes: StashBox[];
  /** One source per tab, and every id that source links this entity to. */
  boxStashIds: Record<string, string[]>;
  /**
   * The page layer of the source: what the address's `endpoint` parameter
   * says, or null when it names nothing.
   */
  pageEndpoint: string | null;
  /** The sources this entity is linked to, in the settings' order. */
  sourceOptions: EntitySource[];
  /**
   * How many stash-box links the entity itself carries — any endpoint, enabled
   * or not. Zero is a page the tab cannot say anything about.
   */
  entityLinks: number;
  /** The source the tab reads now (page layer, then session, then order). */
  sourceEndpoint: string;
  // catalog data
  cachedMissing: EntityWorkItem[];
  /** The read's pager window: where every pager number comes from. */
  tabWindow: CatalogWindow | null;
  /** The last read could not read the ownership mirror: the total is a guess. */
  tabOwnedFailed: boolean;
  /** The stored pages cover the source's list (a fact, not a mode). */
  tabStoredWhole: boolean;
  /** The read the window above answered: a filter change is a new list. */
  tabWindowKey: string;
  /** A page read (or the whole-list read behind one) is in flight. */
  pageLoading: boolean;
  /**
   * The fresh read behind the quick first paint is running: the rows stay on
   * screen and the status line says so instead of the loading panel.
   */
  refreshing: boolean;
  /** That read failed: the rows stay and the status line offers the retry. */
  refreshFailed: boolean;
  tabFetchedAt: number;
  /** Rows the current read returned after all filters (paged mode total). */
  filteredCount: number;
  /**
   * Bumped when a fact outside the store changed — a scene's decision, so the
   * cards recompute their marks. Nothing else reads it.
   */
  revision: number;
}

const initial: SessionState = {
  performerId: null,
  entityType: "performer",
  loadGeneration: 0,
  loadError: "",
  viewState: "",
  loadInitiated: false,
  perPage: 40,
  currentPage: 1,
  sortKey: "date",
  sortDir: "DESC",
  sortSeed: 0,
  pendingPage: null,
  tabActive: false,
  zoom: 1,
  searchQuery: "",
  criteria: [],
  sceneState: "normal",
  sceneStateFrozen: false,
  releasedOnly: true,
  releasedFrozen: false,
  includeOwned: false,
  ownedFrozen: false,
  queryBoxes: [],
  boxStashIds: {},
  pageEndpoint: null,
  sourceOptions: [],
  entityLinks: 0,
  sourceEndpoint: "",
  cachedMissing: [],
  tabWindow: null,
  tabOwnedFailed: false,
  tabStoredWhole: false,
  tabWindowKey: "",
  pageLoading: false,
  refreshing: false,
  refreshFailed: false,
  tabFetchedAt: 0,
  filteredCount: 0,
  revision: 0,
};

export const useTabStore = create<SessionState>(() => ({ ...initial }));

/**
 * The state object the non-React half has always used, now a write-through
 * view of the store: every read comes from the current state, and every write
 * lands in it (and notifies React). Keeping this shape means the controller,
 * the watcher and the tests did not have to learn a new access pattern when
 * the two copies (the plain object and the published view) became one.
 */
export const sessionState: SessionState = new Proxy(initial, {
  get(_target, key: string | symbol) {
    return useTabStore.getState()[key as keyof SessionState];
  },
  set(_target, key: string | symbol, value) {
    useTabStore.setState({ [key]: value } as Partial<SessionState>);
    return true;
  },
});

/** A repaint for a change the store cannot see (a decision was written). */
export function notifyTab(): void {
  useTabStore.setState((state) => ({ revision: state.revision + 1 }));
}
