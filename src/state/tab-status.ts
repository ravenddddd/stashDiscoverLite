/**
 * The small slice the React status bar reads.
 *
 * The tab's real state is still `sessionState`, written by the DOM renderer.
 * This module is the bridge: `renderTabContent` publishes the few values the
 * status bar shows, and the bar re-renders through `useSyncExternalStore`.
 * Snapshot identity only changes when a field does, so subscribers are not
 * woken by identical updates (which would loop in React).
 */

export interface TabStatusState {
  sceneCount: number;
  sourceCount: number;
  viewState: string;
  syncing: boolean;
  syncedPages: number;
  syncError: string;
  lastSyncedAt: number;
}

const INITIAL: TabStatusState = {
  sceneCount: 0,
  sourceCount: 0,
  viewState: "",
  syncing: false,
  syncedPages: 0,
  syncError: "",
  lastSyncedAt: 0,
};

let state: TabStatusState = INITIAL;
const listeners = new Set<() => void>();

export function getTabStatus(): TabStatusState {
  return state;
}

export function subscribeTabStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function updateTabStatus(patch: Partial<TabStatusState>): void {
  const next: TabStatusState = { ...state, ...patch };
  if (
    next.sceneCount === state.sceneCount &&
    next.sourceCount === state.sourceCount &&
    next.viewState === state.viewState &&
    next.syncing === state.syncing &&
    next.syncedPages === state.syncedPages &&
    next.syncError === state.syncError &&
    next.lastSyncedAt === state.lastSyncedAt
  ) {
    return;
  }
  state = next;
  for (const listener of listeners) listener();
}
