/**
 * Which result columns are hidden.
 *
 * The layout is a long-lived reader preference: it is stored in the
 * `searchPrefs` setting (see `search-advanced-storage`), not in the
 * session-scoped search options. The title column identifies a row and cannot
 * be hidden.
 */

export type ColumnKey =
  | "title"
  | "badge"
  | "indexer"
  | "age"
  | "size"
  | "seeders"
  | "leechers";

export interface ColumnOption {
  key: ColumnKey;
  labelKey: string;
  locked?: boolean;
}

export const COLUMN_OPTIONS: ColumnOption[] = [
  { key: "title", labelKey: "search.col.title", locked: true },
  { key: "badge", labelKey: "search.col.discount" },
  { key: "indexer", labelKey: "search.col.indexer" },
  { key: "age", labelKey: "search.col.age" },
  { key: "size", labelKey: "search.col.size" },
  { key: "seeders", labelKey: "search.col.seeders" },
  { key: "leechers", labelKey: "search.col.leechers" },
];

const HIDEABLE = new Set<ColumnKey>(
  COLUMN_OPTIONS.filter((option) => !option.locked).map((option) => option.key)
);

/** Whether a stored column key is one this table can hide. */
export function isHideableColumn(value: unknown): value is ColumnKey {
  return typeof value === "string" && HIDEABLE.has(value as ColumnKey);
}
