/**
 * Which result columns are hidden.
 *
 * The layout is a long-lived reader preference: it is stored in the
 * `searchPrefs` setting (see `search/advanced/storage`), not in the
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
  {
    key: "title",
    labelKey: "sdl.dialog.search.results.column.title",
    locked: true,
  },
  { key: "badge", labelKey: "sdl.dialog.search.results.column.discount" },
  { key: "indexer", labelKey: "sdl.general.indexer" },
  { key: "age", labelKey: "sdl.dialog.search.results.column.age" },
  { key: "size", labelKey: "sdl.dialog.search.results.column.size" },
  { key: "seeders", labelKey: "sdl.dialog.search.results.column.seeders" },
  { key: "leechers", labelKey: "sdl.dialog.search.results.column.leechers" },
];

const HIDEABLE = new Set<ColumnKey>(
  COLUMN_OPTIONS.filter((option) => !option.locked).map((option) => option.key)
);

/** Whether a stored column key is one this table can hide. */
export function isHideableColumn(value: unknown): value is ColumnKey {
  return typeof value === "string" && HIDEABLE.has(value as ColumnKey);
}
