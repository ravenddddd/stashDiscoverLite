/**
 * The page's navigation tabs, and the views that have no tab of their own.
 *
 * The labels are catalog keys: the chrome formats them at render time, so a
 * language change needs no rebuild of this table.
 */
import { faClock, faFire, faHouse, faRss, faUsers } from "@/native/stash";

export interface NavView {
  id: string;
  /** A Font Awesome definition, rendered with `Icon`. */
  icon: unknown;
  label: string;
}

export const VIEWS: NavView[] = [
  { id: "overview", icon: faHouse, label: "dp.nav.overview" },
  // `latest` is the subscriptions' window ("订阅近期" since v22); `newest` is
  // the source's own newest list.
  { id: "latest", icon: faRss, label: "dp.nav.subscribed" },
  { id: "newest", icon: faClock, label: "dp.nav.latest" },
  { id: "trending", icon: faFire, label: "dp.nav.trending" },
  { id: "performers", icon: faUsers, label: "dp.nav.performers" },
];

/** Views without a tab; reached from cards, notices and the settings view. */
export const EXTRA_VIEWS: Record<string, 1> = { settings: 1 };
