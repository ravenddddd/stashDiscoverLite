/**
 * The overview's layout: which modules it shows, in what order, and how tall.
 *
 * One entry is a module type and a row count. A type appears at most once —
 * two "Trending" sections would answer the same question twice — so the dialog
 * only offers the types the layout does not have yet.
 *
 * The layout lives in the plugin settings under `overviewLayout` as a JSON
 * string, the shape `sources` and `scraperBackend` use: the settings map itself
 * is flat. A missing or unreadable value is the default layout; an array the
 * reader wrote is trusted after its entries are checked — unknown types and
 * repeats are dropped, and a row count lands between one and three. An empty
 * array is an answer too: the reader emptied the overview on purpose.
 */
import { settingDefault } from "@/config/settings-registry";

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
  /** Rows of cards the module shows; the reader edits this in the dialog. */
  rows: number;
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

export const MIN_ROWS = 1;
export const MAX_ROWS = 3;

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

/** A stored row count, between one and three; anything else is one row. */
export function clampRows(value: unknown): number {
  const rows = Number(value);
  if (!Number.isFinite(rows)) return MIN_ROWS;
  return Math.min(MAX_ROWS, Math.max(MIN_ROWS, Math.round(rows)));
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
    const entry = item as { type?: unknown; rows?: unknown } | null;
    const type = entry?.type;
    if (!isOverviewType(type) || seen.has(type)) continue;
    seen.add(type);
    out.push({ type, rows: clampRows(entry?.rows) });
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
