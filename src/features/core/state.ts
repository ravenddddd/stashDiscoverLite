import { create } from "zustand";
import { DEFAULT_PERFORMER_SOURCE } from "@/config/performer-list";
import type {
  PerformerSortDir,
  PerformerSortKey,
  PerformerSource,
} from "@/config/performer-list";
import type { SortDir, SortKey } from "@/config/sort";
import { DEFAULT_SEARCH_BY, type SearchBy } from "@/config/search";

/** The list page size when the preference names none (Stash's own default). */
export const DEFAULT_PAGE_SIZE = 40;

/** The most rows one `catalog.stream` call answers; the server clamps here. */
export const MAX_STREAM_PAGE_SIZE = 500;

/** Clamp a requested page size to what one stream read can ask for. */
export function clampStreamPageSize(size: number): number {
  const integer = Number.isFinite(size) ? Math.floor(size) : 0;
  return Math.min(Math.max(integer, 1), MAX_STREAM_PAGE_SIZE);
}

/** The page's navigation layer: the view and the entity address it shows. */
export interface PageNavigationState {
  /**
   * The view on screen: the page's own tabs (`overview`, the scenes modes,
   * `performers`, `downloads`), the settings view, or one entity page
   * (`performerFilter`, `studioFilter`, `tagFilter`).
   */
  view: string;
  /**
   * The scenes tab's last mode (subscribed|newest|trending|cached|search);
   * empty until the tab opens one, which the mode codec resolves.
   */
  scenesMode: string;
  /**
   * The page layer of the source choice for the list views: the address's
   * `endpoint` parameter, or null when the browser's pick (or the settings'
   * order) answers. Never saved.
   */
  sourceEndpoint: string | null;
  /** Performer-filter view: the actorsWithNew group it came from. */
  performerGroup: unknown;
  /** The performer id the URL names, for a deep link into the filter view. */
  performerId: string | null;
  /** The source that link came from, when it is not the selected one. */
  performerEndpoint: string | null;
  /** The performer page's tab, as the address names it (`scenes`, `recent`). */
  performerTab: string | null;
  /** The sort to give back when the hot tab is left; set on the way in. */
  hotReturnSort: { key: SortKey; dir: SortDir; seed: number } | null;
  /** Studio-filter view: the studio the address names, and its source. */
  studioId: string | null;
  studioEndpoint: string | null;
  studioTab: string | null;
  /** Tag-filter view: the tag the address names, and its source. */
  tagId: string | null;
  tagEndpoint: string | null;
  tagTab: string | null;
}

/** The page's list controls: search, filter criteria, order and paging. */
export interface PageQueryState {
  /** The list's free-text search (`q`), a page layer from the address. */
  search: string;
  /** Which scene field the search mode queries (`code` or `title`). */
  searchBy: SearchBy;
  /**
   * Counts the search mode's reads: a submitted term, or one an address
   * named. The mode reads nothing on its own, so this is what the view
   * watches — the term alone cannot say "ask again" when it is unchanged.
   */
  searchRun: number;
  /** The filter dialog's criteria, as the address's `c=` entries. */
  criteria: string[];
  page: number;
  /** The list's sort key, from the address or the view's default. */
  sortKey: SortKey;
  /** Its direction (`asc` or `desc`). */
  sortDir: SortDir;
  /** The shuffle seed, when the sort is `random`; 0 otherwise. */
  sortSeed: number;
  /** The performers tab's list (local|co|hot|cached), from `?mode=`. */
  performerSource: PerformerSource;
  /** The performers sort control's key; empty is the list's natural order. */
  performerSort: PerformerSortKey;
  performerSortDir: PerformerSortDir;
  /** The `random` sort's seed; null for the other sorts. */
  performerSeed: number | null;
  /** The page size the lists are drawn at, for this page load. */
  pageSize: number;
}

/** One dataset's cache, failure and loading marks. */
export interface DatasetEntry {
  data?: unknown;
  error?: unknown;
  loading: boolean;
  refreshing: boolean;
}

/**
 * The Discover page's state, in immutable slices.
 *
 * `navigation` and `query` hold the page layers and the address; `datasets`
 * holds every fetched window by key. Writes replace the slice or the one
 * dataset entry, so zustand subscribers see exactly what changed.
 */
export interface PageStoreState {
  navigation: PageNavigationState;
  query: PageQueryState;
  datasets: Record<string, DatasetEntry>;
}

/** The fresh state a new page store starts from. */
export function initialPageState(): PageStoreState {
  return {
    navigation: {
      view: "overview",
      scenesMode: "",
      sourceEndpoint: null,
      performerGroup: null,
      performerId: null,
      performerEndpoint: null,
      performerTab: null,
      hotReturnSort: null,
      studioId: null,
      studioEndpoint: null,
      studioTab: null,
      tagId: null,
      tagEndpoint: null,
      tagTab: null,
    },
    query: {
      search: "",
      searchBy: DEFAULT_SEARCH_BY,
      searchRun: 0,
      criteria: [],
      page: 1,
      sortKey: "date",
      sortDir: "desc",
      sortSeed: 0,
      performerSource: DEFAULT_PERFORMER_SOURCE,
      performerSort: "",
      performerSortDir: "asc",
      performerSeed: null,
      pageSize: DEFAULT_PAGE_SIZE,
    },
    datasets: {},
  };
}

export const usePageStore = create<PageStoreState>(() => initialPageState());

export function resetPageStore(): void {
  usePageStore.setState(initialPageState(), true);
}

/** Update the navigation slice with one immutable replacement. */
export function setPageNavigation(patch: Partial<PageNavigationState>): void {
  setPageSlices({ navigation: patch });
}

/** Update the query slice with one immutable replacement. */
export function setPageQuery(patch: Partial<PageQueryState>): void {
  setPageSlices({ query: patch });
}

/** One store update's worth of page slices, for actions that batch fields. */
export interface PageStatePatch {
  navigation: Partial<PageNavigationState>;
  query: Partial<PageQueryState>;
}

/** Apply navigation and query patches in one store update. */
export function setPageSlices(patch: Partial<PageStatePatch>): void {
  usePageStore.setState((state) => ({
    ...(patch.navigation
      ? { navigation: { ...state.navigation, ...patch.navigation } }
      : {}),
    ...(patch.query ? { query: { ...state.query, ...patch.query } } : {}),
  }));
}

/** Merge one dataset entry, preserving the fields the patch does not name. */
export function setPageDataset(
  key: string,
  patch: Partial<DatasetEntry>
): void {
  usePageStore.setState((state) => {
    const current = state.datasets[key] ?? {
      loading: false,
      refreshing: false,
    };
    const changed = Object.entries(patch).some(
      ([field, value]) => current[field as keyof DatasetEntry] !== value
    );
    if (!changed) return state;
    return {
      datasets: {
        ...state.datasets,
        [key]: { ...current, ...patch },
      },
    };
  });
}

/** Drop every cached dataset window before a filter or view re-read. */
export function resetPageDatasets(): void {
  usePageStore.setState({ datasets: {} });
}

/** The DOM anchors the page shell registers; not reactive state. */
export interface PageRefs {
  page: HTMLElement | null;
  content: HTMLElement | null;
}

export const pageRefs: PageRefs = {
  page: null,
  content: null,
};

export function toNum(value: unknown, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

const selectPageSize = (state: PageStoreState): number => {
  const size = toNum(state.query.pageSize, DEFAULT_PAGE_SIZE);
  return size > 0 ? size : DEFAULT_PAGE_SIZE;
};

/** The page size the lists are drawn at, for React subscribers. */
export function usePageSize(): number {
  return usePageStore(selectPageSize);
}

export function setPageSize(size: number): void {
  if (usePageStore.getState().query.pageSize === size) return;
  setPageQuery({ pageSize: size });
}

export function pageSize(): number {
  return selectPageSize(usePageStore.getState());
}
