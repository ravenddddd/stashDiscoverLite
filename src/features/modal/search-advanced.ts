/**
 * The scene modal's advanced search options.
 *
 * Categories and indexers change the Jackett request; the free-only filter,
 * the sort and the page size only change what is shown. The options live for
 * the browser session, so a new scene keeps the last search's shape without
 * writing a global setting.
 */

import type { CategoryOption } from "@/api/caps";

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
  /** Narrow the category picker to the XXX ids (60xx) and select them all. */
  onlyXxx: boolean;
  /** "" keeps Jackett's order. */
  sortKey: SortKey | "";
  sortDirection: SortDirection;
  pageSize: number;
}

/**
 * Newznab's standard categories, used when no site is picked (the search
 * fans out over every indexer). Once sites are chosen the panel replaces
 * this list with the union of those sites' `t=caps` answers.
 */
export const STANDARD_CATEGORIES: CategoryOption[] = [
  { id: "1000", name: "Console" },
  { id: "1010", name: "Console/NDS" },
  { id: "1020", name: "Console/PSP" },
  { id: "1030", name: "Console/Wii" },
  { id: "1040", name: "Console/Xbox" },
  { id: "1050", name: "Console/Xbox 360" },
  { id: "1060", name: "Console/Wiiware" },
  { id: "1070", name: "Console/Xbox 360 DLC" },
  { id: "1080", name: "Console/PS3" },
  { id: "1090", name: "Console/Other" },
  { id: "1110", name: "Console/3DS" },
  { id: "1120", name: "Console/PS Vita" },
  { id: "1130", name: "Console/WiiU" },
  { id: "1140", name: "Console/Xbox One" },
  { id: "1180", name: "Console/PS4" },
  { id: "2000", name: "Movies" },
  { id: "2010", name: "Movies/Foreign" },
  { id: "2020", name: "Movies/Other" },
  { id: "2030", name: "Movies/SD" },
  { id: "2040", name: "Movies/HD" },
  { id: "2045", name: "Movies/UHD" },
  { id: "2050", name: "Movies/BluRay" },
  { id: "2060", name: "Movies/3D" },
  { id: "2070", name: "Movies/DVD" },
  { id: "2080", name: "Movies/WEB-DL" },
  { id: "3000", name: "Audio" },
  { id: "3010", name: "Audio/MP3" },
  { id: "3020", name: "Audio/Video" },
  { id: "3030", name: "Audio/Audiobook" },
  { id: "3040", name: "Audio/Lossless" },
  { id: "3050", name: "Audio/Other" },
  { id: "3060", name: "Audio/Foreign" },
  { id: "4000", name: "PC" },
  { id: "4010", name: "PC/0day" },
  { id: "4020", name: "PC/ISO" },
  { id: "4030", name: "PC/Mac" },
  { id: "4040", name: "PC/Mobile-Other" },
  { id: "4050", name: "PC/Games" },
  { id: "4060", name: "PC/Mobile-iOS" },
  { id: "4070", name: "PC/Mobile-Android" },
  { id: "5000", name: "TV" },
  { id: "5010", name: "TV/WEB-DL" },
  { id: "5020", name: "TV/Foreign" },
  { id: "5030", name: "TV/SD" },
  { id: "5040", name: "TV/HD" },
  { id: "5045", name: "TV/UHD" },
  { id: "5050", name: "TV/Other" },
  { id: "5060", name: "TV/Sport" },
  { id: "5070", name: "TV/Anime" },
  { id: "5080", name: "TV/Documentary" },
  { id: "5090", name: "TV/x265" },
  { id: "6000", name: "XXX" },
  { id: "6010", name: "XXX/DVD" },
  { id: "6020", name: "XXX/WMV" },
  { id: "6030", name: "XXX/XviD" },
  { id: "6040", name: "XXX/x264" },
  { id: "6045", name: "XXX/UHD" },
  { id: "6050", name: "XXX/Pack" },
  { id: "6060", name: "XXX/ImageSet" },
  { id: "6070", name: "XXX/Other" },
  { id: "6080", name: "XXX/SD" },
  { id: "6090", name: "XXX/WEB-DL" },
  { id: "7000", name: "Books" },
  { id: "7010", name: "Books/Mags" },
  { id: "7020", name: "Books/EBook" },
  { id: "7030", name: "Books/Comics" },
  { id: "7040", name: "Books/Technical" },
  { id: "7050", name: "Books/Other" },
  { id: "7060", name: "Books/Foreign" },
  { id: "8000", name: "Other" },
  { id: "8010", name: "Other/Misc" },
  { id: "8020", name: "Other/Hashed" },
];

export const PAGE_SIZES = [10, 20, 50, 100];

const STORAGE_KEY = "SDR:search:advanced";

export function defaultAdvanced(): SearchAdvanced {
  return {
    categories: [],
    indexers: [],
    onlyFree: false,
    onlyAlive: false,
    onlyXxx: false,
    sortKey: "",
    sortDirection: "desc",
    pageSize: 10,
  };
}

function isSortKey(value: unknown): value is SortKey {
  return (
    value === "title" ||
    value === "age" ||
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
      onlyAlive: parsed.onlyAlive === true,
      onlyXxx: parsed.onlyXxx === true,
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
