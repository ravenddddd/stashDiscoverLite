/**
 * The one thing the data layer cannot own by itself: redrawing the pane.
 *
 * The store notifies React on every write; this is for a change the store
 * cannot see (rows loaded or stored in the page machine).
 */
import { notifyTab } from "@/features/discover-tab/state/session";

/** Repaint the tab. */
export function requestTabRepaint(): void {
  notifyTab();
}
