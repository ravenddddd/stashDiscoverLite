/**
 * List mode's page, mirrored for React.
 *
 * The table itself is still the DOM renderer from `main.ts`; this slice only
 * carries the visible page so the React tree can reserve the slot and call the
 * builder.
 */
import type { MissingSceneItem } from "@/features/tab/data/types";

export interface TabTableState {
  visible: boolean;
  items: MissingSceneItem[];
  revision: number;
}

const INITIAL: TabTableState = { visible: false, items: [], revision: 0 };

let state: TabTableState = INITIAL;
const listeners = new Set<() => void>();

export function getTabTable(): TabTableState {
  return state;
}

export function subscribeTabTable(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function updateTabTable(patch: Partial<TabTableState>): void {
  state = { ...state, ...patch, revision: state.revision + 1 };
  for (const listener of listeners) listener();
}
