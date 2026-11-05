/**
 * The three tab-wide actions the panel and the content header share.
 *
 * They were local functions in `main.ts`; with the pane in React, both a panel
 * button and a header chip call them directly.
 */
import { loadMissingScenes } from "./data/paging";
import { requestTabRepaint } from "./data/runtime";
import { sessionState as _state } from "./state/session";

/** Lift the time window for this session and re-query. */
export function setWindowRelaxed(on: boolean): void {
  _state.windowRelaxed = !!on;
  void loadMissingScenes();
}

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
