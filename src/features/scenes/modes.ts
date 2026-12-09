/**
 * The Scenes tab's own modes, in tab order.
 *
 * The tab row, the view and the page's address sets all read this one table,
 * so a mode cannot exist in one place and be unknown in another. `search` is
 * the fifth mode, and the only one that reads nothing when it opens: its one
 * read waits for the reader to submit a term.
 */
export const SCENE_MODES = [
  { id: "subscribed", label: "sdl.scenes.mode.subscribed" },
  { id: "newest", label: "sdl.scenes.mode.latest" },
  { id: "trending", label: "sdl.scenes.mode.trending" },
  { id: "cached", label: "sdl.scenes.mode.cached" },
  { id: "search", label: "sdl.scenes.mode.search" },
] as const;

/** The scenes tab's internal views; they are what the address resolves to. */
export const MODE_VIEWS = SCENE_MODES.map((mode) => mode.id);

/** Whether a name is one of the tab's modes. */
function isModeView(value: string): boolean {
  return (MODE_VIEWS as readonly string[]).includes(value);
}

/** `?mode=subscribed|newest|trending` -> the internal view; default subscribed. */
export function modeFromSearch(search: string): string {
  const match = /[?&]mode=([a-z]+)/i.exec(search || "");
  const mode = match ? String(match[1]).toLowerCase() : "";
  return isModeView(mode) ? mode : "subscribed";
}

/** The internal view as the address names it. */
export function modeParam(view: string): string {
  return isModeView(view) ? view : "subscribed";
}
