/**
 * The overview's layout: which modules it shows, in what order.
 *
 * One entry is a module type. A type appears at most once — two "Trending"
 * sections would answer the same question twice — so the dialog only offers
 * the types the layout does not have yet. There is no row count: native
 * Stash's front page draws each module as a carousel of one window's cards,
 * and the carousel's pages do the paging.
 *
 * The layout lives in the plugin settings under `overviewLayout` as JSON, the
 * shape `sources` and `scraperBackend` use. A missing or unreadable value is
 * the default layout; an array the reader wrote is trusted after its entries
 * are checked — unknown types and repeats are dropped. An empty array is an
 * answer too: the reader emptied the overview on purpose.
 */
import { moveItem } from "@/lib/lists";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { settingBool, settingDefault } from "@/config/settings-registry";

/** One row's window: native Stash's front page reads 25 cards per row. */
export const OVERVIEW_LIMIT = 25;

export const OVERVIEW_TYPES = [
  "scene.subscribed",
  "scene.latest",
  "scene.trending",
  "performer.recent",
  "performer.costars",
  "performer.trending",
] as const;

export type OverviewType = (typeof OVERVIEW_TYPES)[number];

export interface OverviewEntry {
  type: OverviewType;
}

/** The group a type belongs to, for the dialog's tag and the labels. */
export const OVERVIEW_GROUP: Record<OverviewType, "scene" | "performer"> = {
  "scene.subscribed": "scene",
  "scene.latest": "scene",
  "scene.trending": "scene",
  "performer.recent": "performer",
  "performer.costars": "performer",
  "performer.trending": "performer",
};

/**
 * Each type's own name: the overview's section heading and the dialog's row.
 *
 * The two "Trending" entries are why these are not shared with the scenes
 * tabs: one is a scene list, the other a performer list, and they sit in the
 * same page.
 */
export const OVERVIEW_LABEL: Record<OverviewType, string> = {
  "scene.subscribed": "sdl.scenes.mode.subscribed",
  "scene.latest": "sdl.scenes.mode.latest",
  "scene.trending": "sdl.scenes.mode.trending",
  "performer.recent": "sdl.performers.mode.local",
  "performer.costars": "sdl.performers.mode.co",
  "performer.trending": "sdl.performers.mode.hot",
};

/** The datasets a type draws from; the overview asks only for these. */
const DATASETS: Record<OverviewType, readonly string[]> = {
  "scene.subscribed": ["subscribed"],
  "scene.latest": ["newest"],
  "scene.trending": ["trending"],
  "performer.recent": ["localStars"],
  "performer.costars": ["coStars"],
  "performer.trending": ["hotStars"],
};

/** Every dataset any module can need, in the order a read wants them. */
const DATASET_ORDER = [
  "subscribed",
  "newest",
  "trending",
  "coStars",
  "hotStars",
  "localStars",
];

/**
 * The layout a reader who never opened the dialog gets.
 *
 * Written in `settings.json`, the same file the backend reads, so the default
 * the page draws and the default an ops process assumes cannot disagree.
 */
export const DEFAULT_OVERVIEW: readonly OverviewEntry[] = settingDefault(
  "overviewLayout"
) as OverviewEntry[];

function isOverviewType(value: unknown): value is OverviewType {
  return (OVERVIEW_TYPES as readonly unknown[]).includes(value);
}

/**
 * Whether a module's source list is switched on.
 *
 * The newest and trending scene lists are the reader's to close (the refresh
 * settings); a module over a closed list is not drawn, is not offered in the
 * dialog and costs no read. Its layout entry stays, so switching the list
 * back on restores it where it was.
 */
export function overviewTypeEnabled(
  type: OverviewType,
  settings: Record<string, unknown> | null = pluginSettingsSnapshot()
): boolean {
  if (type === "scene.latest") return settingBool(settings, "latestEnabled");
  if (type === "scene.trending") return settingBool(settings, "trendEnabled");
  return true;
}

function defaultEntries(): OverviewEntry[] {
  return DEFAULT_OVERVIEW.map((entry) => ({ ...entry }));
}

/**
 * The stored layout, checked; a value that is not an array at all — missing,
 * half-written, another type — is the default layout.
 */
export function parseOverviewLayout(raw: unknown): OverviewEntry[] {
  if (raw === undefined || raw === null || raw === "") return defaultEntries();
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return defaultEntries();
    }
  }
  if (!Array.isArray(data)) return defaultEntries();
  const seen = new Set<string>();
  const out: OverviewEntry[] = [];
  for (const item of data) {
    const type = (item as { type?: unknown } | null)?.type;
    if (!isOverviewType(type) || seen.has(type)) continue;
    seen.add(type);
    out.push({ type });
  }
  return out;
}

/** The same list with one entry moved, for the drag and for the tests. */
export function moveOverviewEntry(
  list: readonly OverviewEntry[],
  from: number,
  to: number
): OverviewEntry[] {
  return moveItem(
    list.map((entry) => ({ ...entry })),
    from,
    to
  );
}

/**
 * The datasets the overview must read, given the layout: a module that is not
 * in the layout is not fetched, and an empty layout asks for nothing.
 */
export function overviewDataKeys(
  raw: unknown,
  settings: Record<string, unknown> | null = pluginSettingsSnapshot()
): string[] {
  const wanted = new Set<string>();
  for (const entry of parseOverviewLayout(raw)) {
    if (!overviewTypeEnabled(entry.type, settings)) continue;
    for (const key of DATASETS[entry.type]) wanted.add(key);
  }
  return DATASET_ORDER.filter((key) => wanted.has(key));
}
