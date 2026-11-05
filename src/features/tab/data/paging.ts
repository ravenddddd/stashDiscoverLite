/**
 * The tab's load/paging controller.
 *
 * It decides when to fall back from the catalog to the live sources, how many
 * scenes the current page needs, and what the view state is when a load ends.
 * Rendering is the one thing it cannot do itself: every paint goes through
 * `runtime.ts`, which `main.ts` wires to `renderTabContent`.
 */
import { type StashBox, getStashBoxes } from "@/config/boxes";
import { type PluginSettings, getPluginSettings } from "@/config/settings";
import { t } from "@/lib/i18n";
import { whenStoreReady } from "@/stores/server-store";
import { selectionState } from "@/features/tab/selection";
import type { PerformerStashId, ViewState } from "@/features/tab/state/session";
import { sessionState as _state } from "@/features/tab/state/session";
import {
  buildLocalPerformerStashIdMap,
  type LocalEntity,
  loadLocalPerformer,
  loadLocalSceneKeys,
  loadLocalStudio,
} from "./local";
import { requestTabRepaint } from "./runtime";
import {
  brandNameForEndpoint,
  computeResultViewState,
  ensureMissingLoaded,
  getFilteredMissing,
  loadTabFromCatalog,
  sortCachedMissing,
} from "./sources";

/** A load failure that also carries the panel state to show. */
function entityError(kind: string, message: string): Error {
  return Object.assign(new Error(message), { sdrKind: kind });
}

// Decisions hydrate from the server store before the first scan. A fresh
// private window has an empty localStorage, so reading decisions too early
// would paint the wrong ignore state.
let storeHydrated = false;
whenStoreReady().then(() => {
  storeHydrated = true;
});

/** Clears the scan and re-reads the current entity from scratch. */
export async function loadMissingScenes(): Promise<void> {
  const performerId = _state.performerId;
  if (!performerId) return;

  if (!storeHydrated) {
    await whenStoreReady();
    if (_state.performerId === performerId) return loadMissingScenes();
    return;
  }

  _state.loading = true;
  _state.loadInitiated = true;
  _state.viewState = "loading";
  _state.loadError = "";
  _state.errorKind = "";
  _state.currentPage = 1;
  _state.cachedMissing = [];
  _state.boxCursors = {};
  _state.boxExhausted = {};
  _state.boxFailed = {};
  _state.boxStatus = {};
  _state.boxFetched = {};
  _state.boxPageSize = 100;
  _state.boxFetchedTotal = 0;
  _state.boxTotalCount = 0;
  _state.droppedByWindow = 0;
  _state.preferredFallback = false;
  _state.preferredBoxLabel = "";
  _state.showIgnored = false;
  _state.allLoaded = false;
  _state.loadingPage = false;

  // Switching entity (or rescanning) invalidates the selection: the keys no
  // longer match, and a stale count would never clear.
  selectionState.on = false;
  selectionState.keys = {};
  selectionState.items = [];
  selectionState.prog = "";
  requestTabRepaint();

  const isStudio = _state.entityType === "studio";
  try {
    const [performer, localKeys, boxes, settings] = await Promise.all([
      isStudio ? loadLocalStudio(performerId) : loadLocalPerformer(performerId),
      loadLocalSceneKeys(
        isStudio
          ? { studios: { value: [performerId], modifier: "INCLUDES" } }
          : { performers: { value: [performerId], modifier: "INCLUDES" } }
      ),
      getStashBoxes(),
      getPluginSettings(),
    ]);

    if (!performer) {
      throw entityError(
        "fatal",
        isStudio
          ? t("tab.error.studioNotFound")
          : t("tab.error.performerNotFound")
      );
    }

    const stashIdMap = applyEntity(performer, localKeys, boxes);
    if (boxes.length === 0) throw entityError("no-box", t("tab.error.noBox"));

    selectQueryBoxes(boxes, settings, stashIdMap);
    if (_state.queryBoxes.length === 0) {
      throw entityError(
        "no-ids",
        isStudio ? t("tab.error.studioNoIds") : t("tab.error.performerNoIds")
      );
    }

    applyWindows(settings);
    requestTabRepaint();

    // Local performer maps for the card badges.
    _state.localPerformerMaps = {};
    await Promise.all(
      _state.queryBoxes.map(async (box) => {
        try {
          const map = await buildLocalPerformerStashIdMap(box.endpoint);
          _state.localPerformerMaps[box.endpoint.toLowerCase()] = map;
        } catch (error) {
          console.warn(
            "[SDR] local performer map failed for",
            box.name,
            (error as Error | null)?.message
          );
        }
      })
    );

    // Prefer the catalog; fall back to the live sources if it has nothing.
    const fromCatalog = await loadTabFromCatalog();
    if (!fromCatalog) await ensureMissingLoaded(_state.perPage);

    _state.loading = false;
    _state.viewState = computeResultViewState();
    requestTabRepaint();
  } catch (error) {
    console.error("[SDR] load error:", error);
    _state.loading = false;
    _state.loadError = (error as Error | null)?.message ?? String(error);
    _state.errorKind = (error as { sdrKind?: string } | null)?.sdrKind ?? "";
    _state.viewState = (_state.errorKind || "fatal") as ViewState;
    requestTabRepaint();
  }
}

function applyEntity(
  performer: LocalEntity,
  localKeys: Record<string, boolean>,
  boxes: StashBox[]
): Record<string, string> {
  _state.performerName = performer.name ?? "";
  _state.localSceneKeys = localKeys;
  _state.performerStashIds = (performer.stash_ids ?? [])
    .filter(
      (link): link is PerformerStashId =>
        typeof link.endpoint === "string" && !!link.stash_id
    )
    .map((link) => ({
      endpoint: link.endpoint as string,
      stash_id: String(link.stash_id),
    }));
  _state.allBoxes = boxes;

  const stashIdMap: Record<string, string> = {};
  for (const link of performer.stash_ids ?? []) {
    if (link.endpoint && link.stash_id) {
      stashIdMap[link.endpoint.toLowerCase()] = String(link.stash_id);
    }
  }
  _state.localStashIds = stashIdMap;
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
    // A silent fallback reads as "the preferred source does nothing", so the
    // UI is told.
    const fallback = boxes.filter(
      (box) => !!stashIdMap[box.endpoint.toLowerCase()]
    );
    if (fallback.length > 0) {
      queryBoxes = fallback;
      _state.preferredFallback = true;
      const preferredBox = boxes.find((box) =>
        box.endpoint.toLowerCase().includes(preferred)
      );
      _state.preferredBoxLabel = preferredBox
        ? brandNameForEndpoint(preferredBox.endpoint, preferredBox.name)
        : stringSetting(settings, "preferredBox");
    }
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

function applyWindows(settings: PluginSettings): void {
  let recentDays = Number.parseInt(String(settings.recentDays ?? ""), 10);
  if (Number.isNaN(recentDays)) recentDays = 180;
  let previewDays = Number.parseInt(String(settings.previewDays ?? ""), 10);
  if (Number.isNaN(previewDays)) previewDays = 7;

  // The configured window is the restore target; "Unlimited (this session)"
  // only lifts it for this view and never writes the settings.
  _state.cfgRecentDays = recentDays;
  _state.cfgPreviewDays = previewDays;
  if (_state.windowRelaxed) {
    recentDays = 0;
    previewDays = 0;
  }
  _state.recentDays = recentDays;
  _state.previewDays = previewDays;
}

/** Change page, fetching more when the cache does not reach the page yet. */
export function goToPage(pageNum: number): void {
  const searching = (_state.searchQuery || "").trim().length > 0;
  if (searching) {
    // Search paginates over the filtered results already in memory.
    const filtered = getFilteredMissing();
    const maxPage = Math.max(1, Math.ceil(filtered.length / _state.perPage));
    const page = Math.min(Math.max(1, pageNum), maxPage);
    _state.currentPage = page;
    requestTabRepaint();
    return;
  }

  const maxPage = Math.max(
    1,
    Math.ceil(_state.cachedMissing.length / _state.perPage)
  );
  let page = Math.max(1, pageNum);
  if (_state.allLoaded) page = Math.min(page, maxPage);
  _state.currentPage = page;
  loadAndRender(page * _state.perPage);
}

/**
 * Paints the current page from the cache when it is already covered, then tops
 * up in the background. A page start beyond the known results shows the
 * spinner instead.
 */
export function loadAndRender(needed: number): void {
  const known = getFilteredMissing().length;
  const start = (_state.currentPage - 1) * _state.perPage;
  if (known > start) {
    requestTabRepaint();
    if (_state.allLoaded || known >= needed) return;
    const before = _state.cachedMissing.length;
    void ensureMissingLoaded(needed).then(() => {
      if (_state.cachedMissing.length > before) requestTabRepaint();
    });
    return;
  }

  _state.loading = true;
  _state.viewState = "loading";
  requestTabRepaint();
  void ensureMissingLoaded(needed).then(() => {
    _state.loading = false;
    _state.viewState = computeResultViewState();
    requestTabRepaint();
  });
}

/** Change the page size, keeping the cache and returning to page 1. */
export function changePerPage(newPerPage: number): void {
  _state.perPage = newPerPage;
  _state.currentPage = 1;
  loadAndRender(newPerPage);
}

/**
 * Change sort direction. Small fully-loaded result sets are re-sorted in
 * memory; anything else re-queries with the cards hidden.
 */
export function changeSort(dir: "ASC" | "DESC"): void {
  if (_state.sortDir === dir) return;
  _state.sortDir = dir;
  sortCachedMissing();
  _state.currentPage = 1;

  if (_state.allLoaded && _state.cachedMissing.length <= _state.perPage) {
    requestTabRepaint();
    return;
  }

  _state.cachedMissing = [];
  _state.boxCursors = {};
  _state.boxExhausted = {};
  _state.boxFailed = {};
  _state.boxStatus = {};
  _state.boxFetched = {};
  _state.boxPageSize = 100;
  _state.boxFetchedTotal = 0;
  _state.boxTotalCount = 0;
  _state.droppedByWindow = 0;
  _state.allLoaded = false;
  _state.loading = true;
  _state.viewState = "loading";
  requestTabRepaint();

  void ensureMissingLoaded(_state.perPage)
    .then(() => {
      _state.loading = false;
      _state.viewState = computeResultViewState();
      requestTabRepaint();
    })
    .catch((error: unknown) => {
      console.error("[SDR] re-sort query failed:", error);
      _state.loading = false;
      _state.loadError = (error as Error | null)?.message ?? String(error);
      _state.errorKind = (error as { sdrKind?: string } | null)?.sdrKind ?? "";
      _state.viewState = (_state.errorKind || "fatal") as ViewState;
      requestTabRepaint();
    });
}
