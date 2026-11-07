/**
 * The page-level actions a view may take.
 *
 * Views read the state module directly; what they must not do is reach into the
 * render machine, so the handful of actions they need — repaint, switch view,
 * fetch a dataset, refresh, repaint the follow counts — arrive through this one
 * registry. The page installs it after the functions exist.
 */
export interface PageActions {
  /** Rebuild the content area from the current state. */
  render(): void;
  /** Rewrite only the follow counts in place (no node churn under the cursor). */
  paintFollowCounts(): void;
  /** The refresh button: clear every cache for the source and reload. */
  refresh(): void;
  /** Switch the visible view, resetting the page number. */
  switchView(view: string): void;
  /** Start loading the datasets a view needs. */
  ensureData(keys: string[]): void;
  /** Start loading whatever the current view needs. */
  ensureViewData(): void;
  /** Open the performer-filter view for a follow group. */
  openPerfFilter(group: unknown): void;
  /** Open the floating performer modal (co-star or trending card). */
  openPerfModal(payload: unknown): void;
  /** The ignore records, as the main bundle keeps them. */
  ignoredPerformers(): Record<string, unknown>;
  /** The main bundle's follow poll; `force` bypasses its 6h throttle. */
  pollFollows(force?: boolean): void;
  /** Re-run the main bundle's card-grid layout pass. */
  layoutCards(): void;
  /** Write the badge preferences onto nodes that are not in the page yet. */
  applyBadgePrefs(nodes?: HTMLElement[]): void;
  /** Whether the performer is on the ignore list for this source. */
  isPerformerIgnored(endpoint: string, stashId: string): boolean;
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
