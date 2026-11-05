/**
 * The container-level view state the renderer publishes.
 *
 * The pane is one React tree now, so the two things that used to be decided by
 * DOM surgery — "this performer is ignored, show only the notice" and "the
 * content header needs a repaint" — are published here instead.
 */

export interface TabViewState {
  /** A catalog-read failure, shown as one compact line above the grid. */
  errorText: string;
  /** Bumped on every renderer publish; the content header reads it. */
  revision: number;
}

const INITIAL: TabViewState = { errorText: "", revision: 0 };

let state: TabViewState = INITIAL;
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

export function updateTabView(patch: Partial<TabViewState>): void {
  state = { ...state, ...patch, revision: state.revision + 1 };
  for (const listener of listeners) listener();
}

/** Repaint without changing the model (session fields are read directly). */
export function bumpTabView(): void {
  updateTabView({});
}
