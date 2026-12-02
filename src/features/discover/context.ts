/**
 * The page-level actions a view may take.
 *
 * Views read the state module directly; what they must not do is reach into the
 * render machine, so the handful of actions they need — repaint, switch view,
 * fetch a dataset, refresh, repaint the chrome — arrive through this one
 * registry. The page installs it after the functions exist.
 */
import type { SceneStateFilter } from "@/config/scene-state";
import type { SortDir, SortKey } from "@/config/sort";
import type {
  PerformerSortDir,
  PerformerSortKey,
  PerformerSource,
} from "@/config/performer-route";
import type { PerformerGender } from "@/config/performer-filter";

export interface PageActions {
  /** Rebuild the content area from the current state. */
  render(): void;
  /** Switch the visible view, resetting the page number. */
  switchView(view: string): void;
  /**
   * The view's own address, for a real `href` that opens in a new tab. A
   * `search` names a list the view opens at (the actors module's local
   * performers, say), without the page layers the click would carry.
   */
  viewHref?(view: string, search?: string): string;
  /** Start loading the datasets a view needs. */
  ensureData(keys: string[], force?: boolean): void;
  /**
   * The same read, as a promise, for a caller that must wait for the rows
   * before it paints (the scene dialog's page edges). A paged list's window
   * comes from the list's page number, so `force` re-reads it after a turn.
   */
  loadDataset?(key: string, force?: boolean): Promise<void>;
  /**
   * Re-read one dataset while its rows stay on screen: the retry beside a
   * failed background refresh, and what the page does after `Sync` runs.
   */
  refreshDataset?(key: string): void;
  /** Start loading whatever the current view needs. */
  ensureViewData(): void;
  /** Open the performer-filter view for a group of new releases. */
  openPerfFilter(group: unknown, tab?: "recent" | "scenes" | null): void;
  /** Open the floating performer modal (co-star or trending card). */
  openPerformer(payload: unknown): void;
  /** Switch the performer page's tab, naming it in the address. */
  switchPerfTab?(tab: string): void;
  /** Switch the studio page's tab, naming it in the address. */
  switchStudioTab?(tab: string): void;
  /** Switch the tag page's tab, naming it in the address. */
  switchTagTab?(tab: string): void;
  /** Set the page layer of cache-only (config/cache-preference). */
  setCacheOnly?(value: boolean | null): void;
  /**
   * Set the page layer of the released filter and re-read the view with it
   * (null drops the address's parameter and falls back to the session and
   * the default).
   */
  setIncludeUpcoming?(includeUpcoming: boolean | null): void;
  /**
   * Set the page layer of the tri-state scene filter (normal, wanted or
   * ignored), or drop it (null) so the session pick and the setting answer.
   * It rides in the address.
   */
  setSceneState?(sceneState: SceneStateFilter | null): void;
  /**
   * Name the source the list views read in the address (`endpoint=…`), or
   * drop it (null) so the session pick and the settings' order answer.
   */
  setSourceEndpoint?(endpoint: string | null): void;
  /**
   * Name the list's page in the address (`?p=3`). The view re-reads the window
   * itself; this only moves the number so a reload or a link opens it.
   */
  setPage?(page: number): void;
  /**
   * Set the list's sort (config/sort): it rides in the address, starts the
   * list over at page 1 and re-reads it. A sort the source cannot serve makes
   * the list read the cache.
   */
  setSort?(key: SortKey, dir: SortDir): void;
  /** Apply the filter dialog's model: criteria, search, page size. */
  setFilter?(next: import("@/native/filter/filter").ListFilterModel): void;
  /**
   * Seed an entity page's window and scene state into its criteria when the
   * address names none, and write the address. Called once the settings land;
   * other views seed their own lists.
   */
  seedSceneCriteria?(): void;
  /**
   * Set the list's free-text search (config/search): it rides in the address,
   * starts the list at page 1 and re-reads it. A source has no search, so a
   * source-backed list reads the cache.
   */
  setSearch?(query: string): void;
  /**
   * Run the search mode's one source query: the reader's term, once. It is a
   * submit, not a filter — the page and the sort never ask again.
   */
  submitSearch?(query: string): void;
  /** Switch the performers list; the address names it (`?mode=`). */
  setPerformerMode?(mode: PerformerSource): void;
  /** Write the performers sort control's choice to the address. */
  setPerformerSort?(key: PerformerSortKey, dir: PerformerSortDir): void;
  /** Draw a new seed for the performers random sort. */
  reshufflePerformerSort?(): void;
  /**
   * Set the performers filter (the encoded criteria and the search). They
   * ride in the address
   * and only narrow the cards on screen.
   */
  setPerformerFilter?(
    patch: Partial<{
      gender: PerformerGender | null;
      trans: boolean | null;
      lib: boolean | null;
      /** The filter dialog's criteria, as the address `c` values. */
      criteria: string[];
      /** The dialog's search term; omitted leaves the page's own. */
      search: string;
    }>
  ): void;
  /**
   * Open one entity on another source's page, the address naming both the
   * entity's id there and that source.
   */
  openEntitySource?(
    kind: "performer" | "studio" | "tag",
    boxId: string,
    endpoint: string
  ): void;
  /** The ignore records, as the main bundle keeps them. */
  ignoredPerformers(): Record<string, unknown>;
  /** Re-run the main bundle's card-grid layout pass. */
  layoutCards(): void;
  /** Write the badge preferences onto nodes that are not in the page yet. */
  /** Whether the performer is on the ignore list for this source. */
  /** Removes an ignore record; false when the write failed. */
  restoreIgnore(kind: string, key: string): boolean;
  /** The main bundle's toast. */
  toast(text: string, options?: Record<string, unknown>): void;
  /** Stash's own GraphQL, for the local-library reads. */
  callGQL<T = unknown>(
    query: string,
    variables?: Record<string, unknown>
  ): Promise<T>;
}

let actions: PageActions | null = null;

export function setPageActions(next: PageActions | null): void {
  actions = next;
}

export function pageActions(): PageActions {
  if (!actions) throw new Error("page actions are not installed");
  return actions;
}
