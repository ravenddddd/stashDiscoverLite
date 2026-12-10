/**
 * The performers list's page-layer vocabulary: which list, the sort key and
 * its direction.
 *
 * The address (`?mode=`, `?sort=`, `?dir=`, `?seed=`) reads and writes these;
 * the codec itself lives with the performers feature
 * (`features/performers/route.ts`), which owns the labels.
 */

/** The list the tab shows; the address `?mode=` names one. */
export const PERFORMER_SOURCES = ["local", "co", "hot", "cached"] as const;
export type PerformerSource = (typeof PERFORMER_SOURCES)[number];

/** Every sort key the address may name; `""` is the natural order. */
export const PERFORMER_SORTS = [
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
] as const;
export type PerformerSortKey = (typeof PERFORMER_SORTS)[number];

export type PerformerSortDir = "asc" | "desc";

export const DEFAULT_PERFORMER_SOURCE: PerformerSource = "cached";

/** The direction a sort key starts in. */
export function defaultPerformerSortDir(
  key: PerformerSortKey
): PerformerSortDir {
  return key === "name" ? "asc" : "desc";
}
