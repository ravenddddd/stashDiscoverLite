/**
 * The callbacks the tab's React tree hands back to the plugin.
 *
 * Opening the scene dialog is still owned outside the tab (the dialog is one
 * module shared by every surface), so the grid calls back through this slot
 * instead of importing the dialog into the tab.
 */

export interface TabHandlers {
  /** A card was clicked; the scene dialog opens it. */
  onCard(item: unknown): void;
}

let handlers: Partial<TabHandlers> = {};

export function setTabHandlers(next: Partial<TabHandlers>): void {
  handlers = next;
}

export function getTabHandlers(): Partial<TabHandlers> {
  return handlers;
}
