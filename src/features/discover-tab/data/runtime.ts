/**
 * The one thing the data layer cannot own by itself: redrawing the pane.
 *
 * The store notifies React on every write; this is for a change the store
 * cannot see (a scene's decision was written to the decisions store), which
 * bumps the store's revision so the cards recompute their marks.
 */
import { notifyTab } from "@/features/discover-tab/state/session";

/** Repaint the tab. */
export function requestTabRepaint(): void {
  notifyTab();
}
