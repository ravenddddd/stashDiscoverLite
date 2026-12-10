/**
 * The Scenes tab's own modes, in tab order.
 *
 * The tab row, the view and the page's address sets all read this one table,
 * so a mode cannot exist in one place and be unknown in another. `search` is
 * the fifth mode, and the only one that reads nothing when it opens: its one
 * read waits for the reader to submit a term.
 */
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { settingBool } from "@/config/settings-registry";

export const SCENE_MODES = [
  { id: "subscribed", label: "sdl.scenes.mode.subscribed" },
  { id: "newest", label: "sdl.scenes.mode.latest" },
  { id: "trending", label: "sdl.scenes.mode.trending" },
  { id: "cached", label: "sdl.scenes.mode.cached" },
  { id: "search", label: "sdl.scenes.mode.search" },
] as const;

/** The scenes tab's internal views; they are what the address resolves to. */
export const MODE_VIEWS = SCENE_MODES.map((mode) => mode.id);

/** The mode a bare `/scenes` address opens: the store's cached rows. */
export const DEFAULT_SCENE_MODE = "cached";

/** Whether a name is one of the tab's modes. */
function isModeView(value: string): boolean {
  return (MODE_VIEWS as readonly string[]).includes(value);
}

/**
 * Whether a scene mode's source list is switched on.
 *
 * The newest and trending lists are the reader's to close (the refresh
 * settings); a closed one hides its tab, answers no read, and an address that
 * names it opens the subscription feed instead.
 */
export function sceneModeEnabled(
  id: string,
  settings: Record<string, unknown> | null = pluginSettingsSnapshot()
): boolean {
  if (id === "newest") return settingBool(settings, "latestEnabled");
  if (id === "trending") return settingBool(settings, "trendEnabled");
  return true;
}

/** The modes the tab row offers, in tab order. */
export function enabledSceneModes(
  settings: Record<string, unknown> | null = pluginSettingsSnapshot()
): ReadonlyArray<(typeof SCENE_MODES)[number]> {
  return SCENE_MODES.filter((mode) => sceneModeEnabled(mode.id, settings));
}

/** A mode id, with a closed list answering the default (cached) list. */
export function enabledMode(
  view: string,
  settings: Record<string, unknown> | null = pluginSettingsSnapshot()
): string {
  return sceneModeEnabled(view, settings) ? view : DEFAULT_SCENE_MODE;
}

/** `?mode=subscribed|newest|trending|cached` -> the internal view; bare is cached. */
export function modeFromSearch(
  search: string,
  settings: Record<string, unknown> | null = pluginSettingsSnapshot()
): string {
  const match = /[?&]mode=([a-z]+)/i.exec(search || "");
  const mode = match ? String(match[1]).toLowerCase() : "";
  return isModeView(mode) ? enabledMode(mode, settings) : DEFAULT_SCENE_MODE;
}

/** The internal view as the address names it; an unset one names the default. */
export function modeParam(view: string): string {
  return isModeView(view) ? view : DEFAULT_SCENE_MODE;
}
