/**
 * The scene dialog's advanced search options.
 *
 * Categories and indexers change the indexer request; the free-only filter,
 * the sort and the page size only change what is shown. The stored shape lives
 * in the `searchAdvanced` / `searchPrefs` settings (see
 * `search/advanced/storage`); this module is the in-memory shape and the pure
 * filtering and sorting.
 */

export type SortKey = "title" | "age" | "size" | "seeders" | "leechers";
export type SortDirection = "asc" | "desc";

export interface SearchAdvanced {
  /** Newznab category ids; empty means every category. */
  categories: string[];
  /** Jackett indexer ids; empty means the aggregate endpoint. */
  indexers: string[];
  /** Show only results whose download volume factor is 0. */
  onlyFree: boolean;
  /** Hide results known to have no seeders; an unknown count counts as alive. */
  onlyAlive: boolean;
  /** "" keeps Jackett's order. */
  sortKey: SortKey | "";
  sortDirection: SortDirection;
  pageSize: number;
}

export const PAGE_SIZES = [10, 20, 50, 100];

export function defaultAdvanced(): SearchAdvanced {
  return {
    categories: [],
    indexers: [],
    onlyFree: false,
    onlyAlive: false,
    sortKey: "",
    sortDirection: "desc",
    pageSize: 10,
  };
}

export function isSortKey(value: unknown): value is SortKey {
  return (
    value === "title" ||
    value === "age" ||
    value === "size" ||
    value === "seeders" ||
    value === "leechers"
  );
}

/**
 * Whether every chosen category is a 60xx one: the XXX shortcut's state, and
 * the rule that narrows the category picker to those ids.
 */
export function isXxxOnly(categories: readonly string[]): boolean {
  return categories.length > 0 && categories.every((id) => id.startsWith("60"));
}

interface Filterable {
  download_volume?: number;
  seeders?: number;
}

export function filterResults<T extends Filterable>(
  items: readonly T[],
  advanced: SearchAdvanced
): T[] {
  return items.filter((item) => {
    if (advanced.onlyFree && item.download_volume !== 0) return false;
    // Only a known zero is dead: missing counts (undefined or null) pass.
    if (advanced.onlyAlive && item.seeders === 0) return false;
    return true;
  });
}

interface Sortable {
  title?: string | null;
  pub_date?: string | null;
  size?: number;
  seeders?: number;
  leechers?: number;
}

/** A release's publish time in milliseconds; unknown dates sort as 0. */
function publishedAt(value: string | null | undefined): number {
  const time = Date.parse(String(value ?? ""));
  return Number.isFinite(time) ? time : 0;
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
      case "age":
        return (publishedAt(a.pub_date) - publishedAt(b.pub_date)) * direction;
      case "size":
        return ((a.size ?? 0) - (b.size ?? 0)) * direction;
      case "seeders":
        return ((a.seeders ?? -1) - (b.seeders ?? -1)) * direction;
      default:
        return ((a.leechers ?? -1) - (b.leechers ?? -1)) * direction;
    }
  });
}
