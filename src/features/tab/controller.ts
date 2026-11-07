/**
 * The tab's controller: load, paging, and the small view actions.
 *
 * The tab reads the shadow catalog and nothing else: no stash-box request is
 * made when it opens. The whole result set is in memory, so paging, the page
 * size and the sort are local operations.
 */
import { type StashBox, getStashBoxes } from "@/config/boxes";
import { type PluginSettings, getPluginSettings } from "@/config/settings";
import { t } from "@/lib/i18n";
import { whenStoreReady } from "@/stores/server-store";
import { useSelection } from "@/features/tab/selection";
import { sessionState as _state } from "@/features/tab/state/session";
import {
  type LocalEntity,
  loadLocalPerformer,
  loadLocalStudio,
} from "./data/local";
import { requestTabRepaint } from "./data/runtime";
import { syncOnPageOpen } from "@/sync/schedule";
import {
  getFilteredMissing,
  loadTabFromCatalog,
  sortCachedMissing,
} from "./data/sources";

// Decisions hydrate from the server store before the first read. A fresh
// private window has an empty localStorage, so reading decisions too early
// would paint the wrong ignore state.
let storeHydrated = false;
whenStoreReady().then(() => {
  storeHydrated = true;
});

/**
 * Reads what the catalog has for the current entity.
 *
 * An entity the catalog does not cover yet comes back empty — the tab shows
 * the native "0-0 of 0" rather than explaining the sync away.
 */
export async function loadMissingScenes(): Promise<void> {
  const performerId = _state.performerId;
  if (!performerId) return;

  if (!storeHydrated) {
    await whenStoreReady();
    if (_state.performerId === performerId) return loadMissingScenes();
    return;
  }

  // Opening the tab asks for fresh data; the scheduler rate-limits it.
  syncOnPageOpen();
  _state.loadInitiated = true;
  _state.loadError = "";
  _state.currentPage = 1;
  _state.cachedMissing = [];
  _state.showIgnored = false;

  // Switching entity invalidates the selection: the keys no longer match.
  useSelection.setState({ on: false, keys: {}, items: [], prog: "" });
  requestTabRepaint();

  const isStudio = _state.entityType === "studio";
  try {
    const [performer, boxes, settings] = await Promise.all([
      isStudio ? loadLocalStudio(performerId) : loadLocalPerformer(performerId),
      getStashBoxes(),
      getPluginSettings(),
    ]);

    if (!performer) {
      throw new Error(
        isStudio
          ? t("tab.error.studioNotFound")
          : t("tab.error.performerNotFound")
      );
    }

    const stashIdMap = applyEntity(performer);
    selectQueryBoxes(boxes, settings, stashIdMap);

    await loadTabFromCatalog();
    // The catalog is read whole; there is no "load as you page" left.
    _state.allLoaded = true;
    _state.viewState = "content";
    requestTabRepaint();
  } catch (error) {
    console.error("[SDR] catalog read failed:", error);
    _state.loadError = (error as Error | null)?.message ?? String(error);
    _state.viewState = "fatal";
    requestTabRepaint();
  }
}

function applyEntity(performer: LocalEntity): Record<string, string> {
  const stashIdMap: Record<string, string> = {};
  for (const link of performer.stash_ids ?? []) {
    if (link.endpoint && link.stash_id) {
      stashIdMap[link.endpoint.toLowerCase()] = String(link.stash_id);
    }
  }
  return stashIdMap;
}

function selectQueryBoxes(
  boxes: StashBox[],
  settings: PluginSettings,
  stashIdMap: Record<string, string>
): void {
  const preferred = stringSetting(settings, "preferredBox")
    .trim()
    .toLowerCase();

  let queryBoxes = boxes.filter((box) => {
    const endpoint = box.endpoint.toLowerCase();
    if (!stashIdMap[endpoint]) return false;
    if (preferred && !endpoint.includes(preferred)) return false;
    return true;
  });

  if (queryBoxes.length === 0 && preferred) {
    queryBoxes = boxes.filter(
      (box) => !!stashIdMap[box.endpoint.toLowerCase()]
    );
  }

  _state.queryBoxes = queryBoxes;
  const boxStashIds: Record<string, string> = {};
  for (const box of queryBoxes) {
    boxStashIds[box.endpoint] = stashIdMap[box.endpoint.toLowerCase()] ?? "";
  }
  _state.boxStashIds = boxStashIds;
}

function stringSetting(settings: PluginSettings, key: string): string {
  const value = settings[key];
  return typeof value === "string" ? value : "";
}

/** Change page; the whole result set is already in memory. */
export function goToPage(pageNum: number): void {
  const filtered = getFilteredMissing();
  const maxPage = Math.max(1, Math.ceil(filtered.length / _state.perPage));
  _state.currentPage = Math.min(Math.max(1, pageNum), maxPage);
  requestTabRepaint();
}

/** Kept for callers that used to request more data; now just repaints. */
export function loadAndRender(): void {
  const filtered = getFilteredMissing();
  const maxPage = Math.max(1, Math.ceil(filtered.length / _state.perPage));
  if (_state.currentPage > maxPage) _state.currentPage = maxPage;
  requestTabRepaint();
}

/** Change the page size, keeping the cache and returning to page 1. */
export function changePerPage(newPerPage: number): void {
  _state.perPage = newPerPage;
  _state.currentPage = 1;
  requestTabRepaint();
}

/** Re-sort in memory and return to page 1. */
export function changeSort(dir: "ASC" | "DESC"): void {
  if (_state.sortDir === dir) return;
  _state.sortDir = dir;
  sortCachedMissing();
  _state.currentPage = 1;
  requestTabRepaint();
}

// ─── View actions ─────────────────────────────────────────────────────────

/**
 * Temporarily show ignored scenes. This is a viewing aid: it writes no ignore
 * record and does not re-query — the scenes are already in `cachedMissing`.
 */
export function setIgnoredShown(on: boolean): void {
  _state.showIgnored = !!on;
  _state.currentPage = 1;
  requestTabRepaint();
}

/** Re-read the catalog (the notice strip's retry). */
export function retryLoad(): void {
  void loadMissingScenes();
}

/** Commit a toolbar search and return to the first page. */
export function setSearchQuery(query: string): void {
  _state.searchQuery = query;
  _state.currentPage = 1;
  requestTabRepaint();
}

/** Card size is a reading preference; it never re-queries. */
export function setZoom(zoom: number): void {
  _state.zoom = zoom;
  requestTabRepaint();
}
