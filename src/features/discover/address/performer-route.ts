/**
 * The performers view's page layer: which list, the search, and the sort.
 *
 *   /performers?mode=local|co|hot&q=…&sort=name&dir=asc&p=2
 *
 * The same `q` and `p` shapes the scene lists use. The sort is carried for the
 * controls that will grow into it; the lists keep their natural order for now.
 */
import { t, tn } from "@/lib/i18n";
import { withParam } from "@/lib/url";

export type PerformerSource = "local" | "co" | "hot" | "cached";
export type PerformerSortDir = "asc" | "desc";
export type PerformerSortKey =
  | ""
  | "name"
  | "scenes"
  | "newest"
  | "random"
  | "birthdate"
  | "height"
  | "measurements"
  | "career_start"
  | "career_end";

export const DEFAULT_PERFORMER_SOURCE: PerformerSource = "co";

const SOURCES: readonly PerformerSource[] = ["local", "co", "hot", "cached"];
const SORTS: readonly PerformerSortKey[] = [
  "",
  "name",
  "scenes",
  "newest",
  "random",
  "birthdate",
  "height",
  "measurements",
  "career_start",
  "career_end",
];

export function isPerformerSource(value: unknown): value is PerformerSource {
  return SOURCES.includes(value as PerformerSource);
}

/** This list's addressing, or null when the address names none. */
export function performerSourceFromSearch(
  search: string
): PerformerSource | null {
  try {
    const value = new URLSearchParams(search || "").get("mode");
    return isPerformerSource(value) ? value : null;
  } catch {
    return null;
  }
}

/** The sort control's value and direction, or null when the address names none. */
export function performerSortFromSearch(search: string): {
  key: PerformerSortKey;
  dir: PerformerSortDir;
} | null {
  try {
    const params = new URLSearchParams(search || "");
    const raw = params.get("sort");
    if (raw === null) return null;
    const key = SORTS.includes(raw as PerformerSortKey)
      ? (raw as PerformerSortKey)
      : "";
    const dir = params.get("dir");
    return {
      key,
      dir: dir === "desc" ? "desc" : "asc",
    };
  } catch {
    return null;
  }
}

/** The direction a sort key starts in. */
export function defaultPerformerDir(key: PerformerSortKey): PerformerSortDir {
  return key === "name" ? "asc" : "desc";
}

/**
 * The sort keys the toolbar offers.
 *
 * Every label but the natural order is Stash's own word for the same sort, so
 * the toolbar says what the native performer list says in every language.
 * `scenes`/`newest` keep their plugin keys in the address but read as the
 * native `scene_count`/`latest_scene`.
 */
const SORT_MESSAGE_IDS: Record<Exclude<PerformerSortKey, "">, string> = {
  name: "name",
  scenes: "scene_count",
  newest: "latest_scene",
  random: "random",
  birthdate: "birthdate",
  height: "height",
  measurements: "measurements",
  career_start: "career_start",
  career_end: "career_end",
};

export function performerSortOptions(): Array<{
  value: string;
  label: string;
}> {
  return SORTS.map((key) => ({
    value: key,
    label:
      key === "" ? t("dp.performers.sort.default") : tn(SORT_MESSAGE_IDS[key]),
  }));
}

/** The `random` sort's seed, or null when the address names none. */
export function performerSeedFromSearch(search: string): number | null {
  try {
    const raw = new URLSearchParams(search || "").get("seed");
    if (!raw || !/^\d+$/.test(raw)) return null;
    return Number(raw);
  } catch {
    return null;
  }
}

/** `url` with the shuffle seed named, or removed when there is none. */
export function withPerformerSeedParam(
  url: string,
  seed: number | null
): string {
  return withParam(url, "seed", seed === null ? null : String(seed));
}

/** `url` with the list named. */
export function withPerformerModeParam(
  url: string,
  source: PerformerSource
): string {
  return withParam(url, "mode", source);
}

/** `url` with the sort named, or both parameters removed for the natural order. */
export function withPerformerSortParams(
  url: string,
  key: PerformerSortKey,
  dir: PerformerSortDir
): string {
  return withParam(
    withParam(url, "sort", key || null),
    "dir",
    key ? dir : null
  );
}
