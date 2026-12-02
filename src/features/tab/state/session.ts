import type { StashBox } from "@/config/boxes";
import type { SceneStateFilter } from "@/config/scene-state";
import type { SortKey } from "@/config/sort";
import type { EntitySource } from "@/config/source-order";
import type { MissingSceneItem } from "@/features/tab/data/catalog-tab";

/**
 * The performer/studio tab's session state.
 *
 * Only what the catalog view needs: who the tab is for, what was read, and how
 * the page is being shown. Everything else that used to live here — live-query
 * bookkeeping, find/link, edit watching, import — has been removed with those
 * features.
 *
 * A field is reset when the entity changes, not when the tab re-renders — the
 * tab is re-created on navigation, and re-reading would lose the page state.
 */

export type EntityType = "performer" | "studio" | "tag";
export type SortDirection = "ASC" | "DESC";
export type ViewState =
  | ""
  | "loading"
  | "content"
  | "empty"
  | "net-fail"
  | "no-box"
  | "fatal"
  | "no-match";

export interface SessionState {
  // identity
  performerId: string | null;
  entityType: EntityType;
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
  /** The filter dialog's criteria, as the address's `c=` entries. */
  criteria: string[];
  /**
   * The tri-state scene filter (config/scene-state): normal, wanted or
   * ignored. `pageSceneState` is the address's own `state` parameter (null
   * when it names none); `sceneState` is the value in use after the session
   * pick and the setting have had their say.
   */
  pageSceneState: SceneStateFilter | null;
  sceneState: SceneStateFilter;
  /** Hide scenes that are not released yet (the toolbar toggle). */
  releasedOnly: boolean;
  /**
   * The page layer of that toggle: what the address's `upcoming` parameter
   * says (see `config/released-preference`), or null when it names nothing.
   */
  pageIncludeUpcoming: boolean | null;
  /** Cache-only in use (config/cache-preference). */
  cacheOnly: boolean;
  /** The page layer of cache-only: the address's `cached` parameter. */
  pageCacheOnly: boolean | null;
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
  cachedMissing: MissingSceneItem[];
  /** The source's count for this entity (all pages). */
  tabTotal: number;
  /** How many the library owns on this source. */
  tabOwned: number;
  /**
   * The owned count arrived. Without it the reach cannot be
   * `total - owned`, and a failed count must not read as "the library owns
   * nothing" (that turns a one-row list into "1 of 800").
   */
  tabOwnedKnown: boolean;
  /** The last read could not read the ownership mirror: the total is a guess. */
  tabOwnedFailed: boolean;
  /**
   * The rows the list can answer, as a read past the end proved, or null. The
   * pager caps its reach there until the tab is opened again — the
   * equivalent of the Discover page's `ceilings`.
   */
  tabCeiling: number | null;
  /** The stored source pages cover the whole list: filter and sort unlock. */
  tabComplete: boolean;
  /** Rows the stored source pages hold: how far the pager may jump. */
  tabStored: number;
  /**
   * The last read answered from the store only (a search, criteria, the
   * cache switch or a stored-rows sort): the source's count says nothing
   * about this list, so its reach is the rows the read matched.
   */
  tabStoreOnly: boolean;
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
  /** Rows the ignore filter took out of the current read. */
  /** Rows the current read returned after all filters (paged mode total). */
  filteredCount: number;
}

export const sessionState: SessionState = {
  performerId: null,
  entityType: "performer",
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
  pageSceneState: null,
  sceneState: "normal",
  releasedOnly: true,
  pageIncludeUpcoming: null,
  cacheOnly: false,
  pageCacheOnly: null,
  queryBoxes: [],
  boxStashIds: {},
  pageEndpoint: null,
  sourceOptions: [],
  entityLinks: 0,
  sourceEndpoint: "",
  cachedMissing: [],
  tabTotal: 0,
  tabOwned: 0,
  tabOwnedKnown: false,
  tabOwnedFailed: false,
  tabCeiling: null,
  tabComplete: false,
  tabStored: 0,
  tabStoreOnly: false,
  pageLoading: false,
  refreshing: false,
  refreshFailed: false,
  tabFetchedAt: 0,
  filteredCount: 0,
};
