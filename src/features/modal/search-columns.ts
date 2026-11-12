/**
 * Which result columns are hidden.
 *
 * A column layout is a long-lived UI preference, not a fact about this search,
 * so it lives in localStorage instead of the session-scoped advanced options.
 * The title column identifies a row and cannot be hidden; load drops it even
 * if an older value contains it.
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

const STORAGE_KEY = "SDL:search:columns";

const HIDEABLE = new Set<ColumnKey>(
  COLUMN_OPTIONS.filter((option) => !option.locked).map((option) => option.key)
);

export function loadHiddenColumns(): ColumnKey[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (key): key is ColumnKey =>
        typeof key === "string" && HIDEABLE.has(key as ColumnKey)
    );
  } catch {
    return [];
  }
}

export function saveHiddenColumns(hidden: ColumnKey[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(hidden));
  } catch {
    // The layout still applies for this panel; only persistence is lost.
  }
}
