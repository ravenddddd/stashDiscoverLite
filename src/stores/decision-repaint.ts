/**
 * The signal that the lists behind a closed decision dialog are stale.
 *
 * A dialog can decide several scenes before it closes; its flush bumps this
 * revision once. The Discover page reloads the pipeline on the change, and
 * the entity pages re-run their reads.
 */
import { create } from "zustand";

export const useDecisionRepaint = create<{ revision: number }>(() => ({
  revision: 0,
}));

/** Signal that the lists behind a closed dialog should re-read. */
export function requestDecisionRepaint(): void {
  useDecisionRepaint.setState((state) => ({ revision: state.revision + 1 }));
}
