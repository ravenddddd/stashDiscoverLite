/**
 * The performers view's page layer: which list, the search, and the sort.
 *
 *   /performers?mode=local|co|hot&q=…&sort=name&dir=asc&p=2
 *
 * The same `q` and `p` shapes the scene lists use. The sort is carried for the
 * controls that will grow into it; the lists keep their natural order for now.
 */
import { t } from "@/lib/i18n";
import { withParam } from "@/lib/url";

export type PerformerSource = "local" | "co" | "hot" | "cached";
export type PerformerSortDir = "asc" | "desc";
export type PerformerSortKey = "" | "name" | "scenes" | "newest";

export const DEFAULT_PERFORMER_SOURCE: PerformerSource = "co";

const SOURCES: readonly PerformerSource[] = ["local", "co", "hot", "cached"];
const SORTS: readonly PerformerSortKey[] = ["", "name", "scenes", "newest"];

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

/** The sort keys the toolbar offers, labelled for the plugin. */
export function performerSortOptions(): Array<{
  value: string;
  label: string;
}> {
  return (["", "name", "scenes", "newest"] as PerformerSortKey[]).map(
    (key) => ({
      value: key,
      label: t(
        key === "" ? "dp.performers.sort.default" : `dp.performers.sort.${key}`
      ),
    })
  );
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
