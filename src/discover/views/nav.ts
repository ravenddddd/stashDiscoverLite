/**
 * The page's navigation tabs, and the views that have no tab of their own.
 *
 * The labels are catalog keys: the chrome formats them at render time, so a
 * language change needs no rebuild of this table.
 */
import {
  faClock,
  faFire,
  faHeart,
  faHouse,
  faThLarge,
  faUsers,
} from "@/native/stash";

export interface NavView {
  id: string;
  /** A Font Awesome definition, rendered with `Icon`. */
  icon: unknown;
  label: string;
}

export const VIEWS: NavView[] = [
  { id: "overview", icon: faHouse, label: "dp.nav.overview" },
  { id: "follow", icon: faHeart, label: "dp.nav.follow" },
  { id: "latest", icon: faClock, label: "dp.nav.latest" },
  { id: "trending", icon: faFire, label: "dp.nav.trending" },
  // Upcoming is not a tab: it is the Latest view's second sub-tab.
  { id: "performers", icon: faUsers, label: "dp.nav.performers" },
  { id: "studios", icon: faThLarge, label: "dp.nav.studios" },
];

/** Views without a tab; reached from cards, notices and the settings view. */
export const EXTRA_VIEWS: Record<string, 1> = { settings: 1, ignored: 1 };
