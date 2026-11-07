/**
 * The page's navigation tabs, and the views that have no tab of their own.
 *
 * The labels are catalog keys: the chrome formats them at render time, so a
 * language change needs no rebuild of this table.
 */
import { icons as I } from "../ui/dom";

export interface NavView {
  id: string;
  icon: string;
  label: string;
}

export const VIEWS: NavView[] = [
  { id: "overview", icon: I.overview, label: "dp.nav.overview" },
  { id: "follow", icon: I.follow, label: "dp.nav.follow" },
  { id: "latest", icon: I.latest, label: "dp.nav.latest" },
  { id: "trending", icon: I.trending, label: "dp.nav.trending" },
  // Upcoming is not a tab: it is the Latest view's second sub-tab.
  { id: "performers", icon: I.performers, label: "dp.nav.performers" },
  { id: "studios", icon: I.studios, label: "dp.nav.studios" },
];

/** Views without a tab; reached from cards, notices and the settings view. */
export const EXTRA_VIEWS: Record<string, 1> = { settings: 1, ignored: 1 };
