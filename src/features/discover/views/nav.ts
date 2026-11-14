/**
 * The page's navigation tabs, and the views that have no tab of their own.
 *
 * The labels are catalog keys: the chrome formats them at render time, so a
 * language change needs no rebuild of this table.
 */
import { faDownload, faHouse, faPlayCircle, faUsers } from "@/native/stash";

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
  { id: "films", icon: faPlayCircle, label: "dp.nav.films" },
  { id: "performers", icon: faUsers, label: "dp.nav.performers" },
  { id: "downloads", icon: faDownload, label: "dp.nav.downloads" },
];

/**
 * The films tab's internal views; they are what the address resolves to.
 *
 * `search` is the fifth mode, and the only one that reads nothing when it
 * opens: its one read waits for the reader to submit a term.
 */
export const MODE_VIEWS = [
  "subscribed",
  "newest",
  "trending",
  "cached",
  "search",
] as const;

/** Views without a tab; reached from cards, notices and the settings view. */
export const EXTRA_VIEWS: Record<string, 1> = { settings: 1 };
