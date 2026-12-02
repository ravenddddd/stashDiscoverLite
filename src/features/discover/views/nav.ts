/**
 * The page's navigation tabs, and the views that have no tab of their own.
 *
 * The labels are catalog keys: the chrome formats them at render time, so a
 * language change needs no rebuild of this table.
 */
import { faDownload, faHouse, faPlayCircle, faUser } from "@/native/stash";

export interface NavView {
  id: string;
  /** A Font Awesome definition, rendered with `Icon`. */
  icon: unknown;
  label: string;
}

export const VIEWS: NavView[] = [
  { id: "overview", icon: faHouse, label: "dp.nav.overview" },
  // One tab for the three lists (subscriptions' window, the source's newest
  // and its ranking); the mode tabs inside pick which.
  { id: "scenes", icon: faPlayCircle, label: "dp.nav.scenes" },
  { id: "performers", icon: faUser, label: "dp.nav.performers" },
  { id: "downloads", icon: faDownload, label: "dp.nav.downloads" },
];

/**
 * The scenes tab's modes, in tab order: the one table the tab row, the view and
 * the shell's sets all read.
 *
 * `search` is the fifth mode, and the only one that reads nothing when it
 * opens: its one read waits for the reader to submit a term.
 */
export const SCENE_MODES = [
  { id: "subscribed", label: "dp.nav.subscribed" },
  { id: "newest", label: "dp.nav.latest" },
  { id: "trending", label: "dp.nav.trending" },
  { id: "cached", label: "dp.nav.cached" },
  { id: "search", label: "dp.nav.search" },
] as const;

/** The scenes tab's internal views; they are what the address resolves to. */
export const MODE_VIEWS = SCENE_MODES.map((mode) => mode.id);

/** Views without a tab; reached from cards, notices and the settings view. */
export const EXTRA_VIEWS: Record<string, 1> = { settings: 1 };
