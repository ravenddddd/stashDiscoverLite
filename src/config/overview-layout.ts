/**
 * The overview's layout: which modules it shows, in what order.
 *
 * One entry is a module type. A type appears at most once — two "Trending"
 * sections would answer the same question twice — so the dialog only offers
 * the types the layout does not have yet. There is no row count: native
 * Stash's front page draws each module as a carousel of one window's cards,
 * and the carousel's pages do the paging. Entries an older build saved carry
 * a `rows` field; it is ignored.
 *
 * The layout lives in the plugin settings under `overviewLayout` as JSON, the
 * shape `sources` and `scraperBackend` use. A missing or unreadable value is
 * the default layout; an array the reader wrote is trusted after its entries
 * are checked — unknown types and repeats are dropped. An empty array is an
 * answer too: the reader emptied the overview on purpose.
 */
import { settingDefault } from "@/config/settings-registry";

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
  "scene.subscribed": "dp.overview.mod.subscribed",
  "scene.latest": "dp.overview.mod.latest",
  "scene.trending": "dp.overview.mod.trending",
  "performer.recent": "dp.overview.mod.recent",
  "performer.costars": "dp.overview.mod.costars",
  "performer.trending": "dp.overview.mod.hotPerformers",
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

export function isOverviewType(value: unknown): value is OverviewType {
  return (OVERVIEW_TYPES as readonly unknown[]).includes(value);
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
    // A string is the terse form a hand-written value may use; an object is
    // what the dialog saves (and what older builds saved, with `rows`).
    const entry = item as { type?: unknown } | string | null;
    const type = typeof entry === "string" ? entry : entry?.type;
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
  const next = list.map((entry) => ({ ...entry }));
  if (from < 0 || to < 0 || from >= next.length || to >= next.length) {
    return next;
  }
  const [entry] = next.splice(from, 1);
  if (entry) next.splice(to, 0, entry);
  return next;
}

/**
 * The datasets the overview must read, given the layout: a module that is not
 * in the layout is not fetched, and an empty layout asks for nothing.
 */
export function overviewDataKeys(raw: unknown): string[] {
  const wanted = new Set<string>();
  for (const entry of parseOverviewLayout(raw)) {
    for (const key of DATASETS[entry.type]) wanted.add(key);
  }
  return DATASET_ORDER.filter((key) => wanted.has(key));
}
