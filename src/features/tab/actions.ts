/**
 * The two actions the content header's notice strip calls.
 */
import { loadMissingScenes } from "./data/paging";
import { requestTabRepaint } from "./data/runtime";
import { sessionState as _state } from "./state/session";

/**
 * Temporarily show ignored scenes. This is a viewing aid: it writes no ignore
 * record and does not re-query — the scenes are already in `cachedMissing`.
 */
export function setIgnoredShown(on: boolean): void {
  _state.showIgnored = !!on;
  _state.currentPage = 1;
  requestTabRepaint();
}

export function retryLoad(): void {
  void loadMissingScenes();
}

/** Commit a toolbar search and return to the first page. */
export function setSearchQuery(query: string): void {
  _state.searchQuery = query;
  _state.currentPage = 1;
  requestTabRepaint();
}

/** Card size is a reading preference; it never re-queries. */
export function setZoom(zoom: number): void {
  _state.zoom = zoom;
  requestTabRepaint();
}
