/**
 * The scene modal's advanced search options.
 *
 * Categories and indexers change the Jackett request; the free-only filter,
 * the sort and the page size only change what is shown. The options live for
 * the browser session, so a new scene keeps the last search's shape without
 * writing a global setting.
 */

export type SortKey = "title" | "size" | "seeders" | "leechers";
export type SortDirection = "asc" | "desc";

export interface SearchAdvanced {
  /** Newznab category ids; empty means every category. */
  categories: string[];
  /** Jackett indexer ids; empty means the aggregate endpoint. */
  indexers: string[];
  /** Show only results whose download volume factor is 0. */
  onlyFree: boolean;
  /** "" keeps Jackett's order. */
  sortKey: SortKey | "";
  sortDirection: SortDirection;
  pageSize: number;
}

export const CATEGORY_OPTIONS = [
  { id: "2000", labelKey: "search.category.movies" },
  { id: "5000", labelKey: "search.category.tv" },
  { id: "6000", labelKey: "search.category.xxx" },
] as const;

export const PAGE_SIZES = [10, 20, 50, 100];

const STORAGE_KEY = "SDR:search:advanced";

export function defaultAdvanced(): SearchAdvanced {
  return {
    categories: [],
    indexers: [],
    onlyFree: false,
    sortKey: "",
    sortDirection: "desc",
    pageSize: 10,
  };
}

function isSortKey(value: unknown): value is SortKey {
  return (
    value === "title" ||
    value === "size" ||
    value === "seeders" ||
    value === "leechers"
  );
}

export function loadAdvanced(): SearchAdvanced {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultAdvanced();
    const parsed = JSON.parse(raw) as Partial<SearchAdvanced>;
    const strings = (value: unknown): string[] =>
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string")
        : [];
    return {
      categories: strings(parsed.categories),
      indexers: strings(parsed.indexers),
      onlyFree: parsed.onlyFree === true,
      sortKey: isSortKey(parsed.sortKey) ? parsed.sortKey : "",
      sortDirection: parsed.sortDirection === "asc" ? "asc" : "desc",
      pageSize: PAGE_SIZES.includes(Number(parsed.pageSize))
        ? Number(parsed.pageSize)
        : 10,
    };
  } catch {
    return defaultAdvanced();
  }
}

export function saveAdvanced(value: SearchAdvanced): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // The options still apply for this panel; only the persistence is lost.
  }
}

interface Filterable {
  download_volume?: number;
}

export function filterResults<T extends Filterable>(
  items: readonly T[],
  advanced: SearchAdvanced
): T[] {
  if (!advanced.onlyFree) return [...items];
  return items.filter((item) => item.download_volume === 0);
}

interface Sortable {
  title?: string | null;
  size?: number;
  seeders?: number;
  leechers?: number;
}

export function sortResults<T extends Sortable>(
  items: readonly T[],
  advanced: SearchAdvanced
): T[] {
  if (!advanced.sortKey) return [...items];
  const direction = advanced.sortDirection === "asc" ? 1 : -1;
  const key = advanced.sortKey;
  return [...items].sort((a, b) => {
    switch (key) {
      case "title":
        return (
          String(a.title ?? "").localeCompare(String(b.title ?? "")) * direction
        );
      case "size":
        return ((a.size ?? 0) - (b.size ?? 0)) * direction;
      case "seeders":
        return ((a.seeders ?? -1) - (b.seeders ?? -1)) * direction;
      default:
        return ((a.leechers ?? -1) - (b.leechers ?? -1)) * direction;
    }
  });
}
