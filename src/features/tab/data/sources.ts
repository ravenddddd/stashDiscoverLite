/**
 * Reading the tab's scenes: the local catalog first, the live sources as a
 * fallback, one box page at a time.
 *
 * Nothing here renders. The two places that need a repaint ask for one through
 * `runtime.ts`; everything else only moves state and data.
 */
import { BOX_SCENE_DETAIL_FIELDS } from "@/api/box-fields";
import { callBoxGQL, callBoxSceneList } from "@/api/boxes";
import type { BoxScene, BoxScenePage } from "@/api/box-types";
import { type StashBox, boxKey } from "@/config/boxes";
import {
  isBoxPageOutOfWindow,
  isSceneOwned as sceneOwnedIn,
  sortMissingScenes,
} from "@/data/scenes";
import { previewCutoffDate, recentCutoffDate } from "@/lib/dates";
import { computeResultViewState as computeViewStateFor } from "@/lib/view-state";
import { dpIgnore } from "@/stores/ignore";
import type { ViewState } from "@/features/tab/state/session";
import { sessionState as _state } from "@/features/tab/state/session";
import { loadCatalogTab } from "./catalog-tab";
import { boxRateLimiter } from "./runtime";
import type { MissingSceneItem } from "./types";

const BRAND_MAP: Record<string, string> = {
  "javstash.org": "JAVStash",
  "stashdb.org": "StashDB",
  "pmvstash.org": "PMVStash",
};

/** "StashDB" for a known host, else the configured name, else the host. */
export function brandNameForEndpoint(
  endpoint: string,
  fallback?: string
): string {
  let host = "";
  try {
    host = new URL(endpoint).host;
  } catch {
    host = String(endpoint || "");
  }
  return BRAND_MAP[host] ?? fallback ?? host;
}

/**
 * One page from one source, decorated as a tab item.
 *
 * The page size adapts to the observed missing density (`boxPageSize`); the
 * source clamps it to 100.
 */
export interface BoxPageResult {
  scenes: MissingSceneItem[];
  count: number;
  hasMore: boolean;
  truncated: boolean;
  skipped: unknown[];
}

export async function fetchBoxPage(
  box: StashBox,
  stashId: string,
  pageNum: number
): Promise<BoxPageResult> {
  const boxPerPage = _state.boxPageSize;
  const input = {
    ...(_state.entityType === "studio"
      ? { studios: { value: [stashId], modifier: "INCLUDES" } }
      : { performers: { value: [stashId], modifier: "INCLUDES" } }),
    sort: "DATE",
    direction: _state.sortDir,
    page: pageNum,
    per_page: boxPerPage,
  };

  const result = await boxRateLimiter.submit(() =>
    callBoxSceneList(box, input)
  );
  if (!result?.scenes)
    return {
      scenes: [],
      count: 0,
      hasMore: false,
      truncated: false,
      skipped: [],
    };

  const page = result as BoxScenePage & {
    truncated?: boolean;
    skipped?: unknown[];
  };
  const scenes: MissingSceneItem[] = page.scenes.map((scene) => ({
    box,
    boxName: brandNameForEndpoint(box.endpoint, box.name || box.endpoint),
    endpoint: box.endpoint,
    scene,
    images: (scene.images ?? []).map((image) => ({
      url: image.url,
      type: "image",
    })),
  }));
  return {
    scenes,
    count: page.count || 0,
    hasMore: page.hasMore ?? page.scenes.length >= boxPerPage,
    truncated: !!page.truncated,
    skipped: page.skipped ?? [],
  };
}

/** Re-sorts the cache by release date in the current direction. */
export function sortCachedMissing(): void {
  sortMissingScenes(_state.cachedMissing, _state.sortDir);
}

/**
 * True when a page's boundary date already crossed the window. Box pages arrive
 * date-sorted in the fetch direction, so every later page is outside it too.
 */
export function boxPageOutOfWindow(
  scenes: readonly MissingSceneItem[]
): boolean {
  return isBoxPageOutOfWindow(scenes, {
    sortDir: _state.sortDir,
    recentCutoff: recentCutoffDate(_state.recentDays),
    previewCutoff: previewCutoffDate(_state.previewDays),
  });
}

/**
 * Fetches pages until the cache covers `needed`, or every source stops.
 *
 * A box that failed this round is skipped, not retried on the next recursive
 * call; a failed source is surfaced to the panel instead of hanging.
 */
export async function ensureMissingLoaded(
  needed: number
): Promise<MissingSceneItem[]> {
  if (_state.allLoaded || _state.cachedMissing.length >= needed) {
    return _state.cachedMissing;
  }
  if (_state.loadingPage) {
    // Wait for the in-flight load, then retry.
    await new Promise<void>((resolve) => {
      const check = setInterval(() => {
        if (!_state.loadingPage) {
          clearInterval(check);
          resolve();
        }
      }, 100);
    });
    return ensureMissingLoaded(needed);
  }
  _state.loadingPage = true;

  const activeBoxes = _state.queryBoxes.filter(
    (box) =>
      !_state.boxExhausted[box.endpoint] && !_state.boxFailed[box.endpoint]
  );
  if (activeBoxes.length === 0) {
    _state.allLoaded = true;
    _state.loadingPage = false;
    return _state.cachedMissing;
  }

  const pageResults = await Promise.all(
    activeBoxes.map(async (box) => {
      const stashId = _state.boxStashIds[box.endpoint] ?? "";
      const pageNum = _state.boxCursors[box.endpoint] || 1;
      try {
        const result = await fetchBoxPage(box, stashId, pageNum);
        _state.boxCursors[box.endpoint] = pageNum + 1;
        delete _state.boxFailed[box.endpoint];
        _state.boxStatus[box.endpoint] = { ok: true, kind: "" };
        _state.boxFetched[box.endpoint] =
          (_state.boxFetched[box.endpoint] || 0) + result.scenes.length;
        if (!result.hasMore) _state.boxExhausted[box.endpoint] = true;
        else if (boxPageOutOfWindow(result.scenes)) {
          _state.boxExhausted[box.endpoint] = true;
        }
        if (result.count && !_state.boxTotalCount) {
          _state.boxTotalCount = result.count;
        }
        return result.scenes;
      } catch (error) {
        const kind =
          (error as { sdrKind?: string } | null)?.sdrKind ?? "unknown";
        console.warn(
          "[SDR] Box page failed for",
          box.name,
          kind,
          (error as Error | null)?.message ?? ""
        );
        _state.boxFailed[box.endpoint] = true;
        _state.boxStatus[box.endpoint] = { ok: false, kind };
        return [] as MissingSceneItem[];
      }
    })
  );

  const newItems = pageResults.flat();
  const recentCutoff = recentCutoffDate(_state.recentDays);
  const previewCutoff = previewCutoffDate(_state.previewDays);
  let droppedNow = 0;
  const filtered = newItems.filter((item) => {
    if (isSceneOwned(item)) return false;
    const releaseDate = item.scene.release_date;
    if (!releaseDate) return true;
    if (recentCutoff && releaseDate < recentCutoff) {
      droppedNow++;
      return false;
    }
    if (previewCutoff && releaseDate > previewCutoff) {
      droppedNow++;
      return false;
    }
    return true;
  });
  _state.droppedByWindow += droppedNow;

  // Dedup by code, merging into whatever the cache already holds.
  const seenCodes: Record<string, true> = {};
  for (const item of _state.cachedMissing) {
    const code = (item.scene.code ?? "").trim().toLowerCase();
    if (code) seenCodes[code] = true;
  }
  for (const item of filtered) {
    const code = (item.scene.code ?? "").trim().toLowerCase();
    if (code) {
      if (seenCodes[code]) continue;
      seenCodes[code] = true;
    }
    _state.cachedMissing.push(item);
  }

  sortCachedMissing();

  // Adapt the page size to the missing density: grow when most of a page is
  // owned or filtered out, shrink toward the expected remaining need when the
  // yield is high.
  _state.boxFetchedTotal += newItems.length;
  const density =
    _state.cachedMissing.length / Math.max(1, _state.boxFetchedTotal);
  const remaining = needed - _state.cachedMissing.length;
  if (density <= 0.25) {
    _state.boxPageSize = Math.min(100, _state.boxPageSize * 2);
  } else {
    const target = Math.max(20, Math.min(100, Math.ceil(remaining / density)));
    if (target > _state.boxPageSize) {
      _state.boxPageSize = Math.min(target, _state.boxPageSize * 2);
    } else if (target < _state.boxPageSize) {
      _state.boxPageSize = target;
    }
  }

  const anyActive = _state.queryBoxes.some(
    (box) =>
      !_state.boxExhausted[box.endpoint] && !_state.boxFailed[box.endpoint]
  );
  if (!anyActive) _state.allLoaded = true;
  _state.loadingPage = false;

  if (_state.cachedMissing.length < needed && !_state.allLoaded) {
    return ensureMissingLoaded(needed);
  }
  return _state.cachedMissing;
}

/** The brand label for a configured source ("StashDB", not the endpoint). */
export function sourceLabel(box: { endpoint: string; name?: string }): string {
  return brandNameForEndpoint(box.endpoint, box.name || box.endpoint);
}

/** Sources that failed in the current round (brand name + failure kind). */
export function failedSources(): Array<{ name: string; kind: string }> {
  const out: Array<{ name: string; kind: string }> = [];
  for (const box of _state.queryBoxes ?? []) {
    const status = _state.boxStatus[box.endpoint];
    if (status && !status.ok) {
      out.push({ name: sourceLabel(box), kind: status.kind });
    }
  }
  return out;
}

// ─── Scene detail (modal) ─────────────────────────────────────────────────
// A session-level LRU: flipping back to a scene should not re-query the source,
// and scene metadata barely changes. Small on purpose — users forget what they
// flipped past.
const DETAIL_CACHE_MAX = 60;
const detailCache = new Map<string, BoxSceneItem>();

export interface BoxSceneItem {
  scene: BoxScene;
  images: Array<{ url: string; type: string }>;
}

export async function fetchBoxSceneDetail(
  box: StashBox,
  sceneId: string
): Promise<BoxSceneItem | null> {
  const cacheKey = `${String(box.endpoint || "").toLowerCase()}|${sceneId}`;
  const cached = detailCache.get(cacheKey);
  if (cached) return cached;

  const data = await boxRateLimiter.submit(() =>
    callBoxGQL<{ findScene?: BoxScene | null }>(
      box.endpoint,
      boxKey(box),
      `query($id:ID!){findScene(id:$id){${BOX_SCENE_DETAIL_FIELDS}}}`,
      { id: sceneId }
    )
  );
  const scene = data?.findScene;
  if (!scene) return null;

  const item: BoxSceneItem = {
    scene,
    images: (scene.images ?? []).map((image) => ({
      url: image.url,
      type: "image",
    })),
  };
  detailCache.set(cacheKey, item);
  if (detailCache.size > DETAIL_CACHE_MAX) {
    const oldest = detailCache.keys().next().value;
    if (oldest !== undefined) detailCache.delete(oldest);
  }
  return item;
}

/** True when the library already has this scene, by box id or by code. */
export function isSceneOwned(
  item: MissingSceneItem,
  keys?: Record<string, boolean>
): boolean {
  return sceneOwnedIn(item, keys ?? _state.localSceneKeys);
}

/**
 * Reads the tab from the catalog. `false` means the catalog has nothing for
 * this entity (not synced yet, or genuinely empty) and the caller should fall
 * back to the live sources.
 */
export async function loadTabFromCatalog(): Promise<boolean> {
  try {
    const result = await loadCatalogTab({
      entityType: _state.entityType,
      boxes: _state.queryBoxes,
      boxStashIds: _state.boxStashIds,
      limit: 1000,
    });
    if (!result.items.length) return false;
    _state.cachedMissing = result.items;
    _state.boxTotalCount = result.count;
    _state.boxFetchedTotal = result.items.length;
    _state.boxPageSize = result.items.length;
    _state.allLoaded = true;
    for (const box of _state.queryBoxes) {
      _state.boxStatus[box.endpoint] = { ok: true, kind: "" };
      _state.boxFetched[box.endpoint] = result.perBox[box.endpoint] ?? 0;
    }
    sortCachedMissing();
    return true;
  } catch (error) {
    console.warn("[SDR] catalog read failed, falling back to sources:", error);
    return false;
  }
}

/** The view state after a finished load (see lib/view-state.ts). */
export function computeResultViewState(): ViewState {
  return computeViewStateFor({
    count: _state.cachedMissing.length,
    boxes: _state.queryBoxes || [],
    status: _state.boxStatus || {},
  });
}

/** True when the scene is on the ignore list. */
export function isItemIgnored(item: MissingSceneItem): boolean {
  const endpoint = item.endpoint ?? item.box?.endpoint;
  return dpIgnore.isSceneIgnored(
    String(endpoint ?? ""),
    String(item.scene?.id ?? "")
  );
}

/** How many found scenes the ignore list is currently hiding. */
export function hiddenIgnoredCount(): number {
  return _state.cachedMissing.filter(isItemIgnored).length;
}

/**
 * The scenes the current view shows: ignore-hidden ones are removed unless
 * "show ignored" is on, then the search query narrows by title, code, studio,
 * director, performers, tags and source name.
 */
export function getFilteredMissing(): MissingSceneItem[] {
  const query = (_state.searchQuery || "").trim().toLowerCase();
  const base = _state.showIgnored
    ? _state.cachedMissing
    : _state.cachedMissing.filter((item) => !isItemIgnored(item));
  if (!query) return base;

  return base.filter((item) => {
    const scene = item.scene as BoxScene & { director?: string | null };
    const haystack = [
      scene.title,
      scene.code,
      scene.details,
      scene.studio?.name,
      scene.director,
      (scene.performers ?? [])
        .map((entry) => entry.performer?.name)
        .filter(Boolean)
        .join(" "),
      (scene.tags ?? [])
        .map((tag) => tag.name)
        .filter(Boolean)
        .join(" "),
      item.boxName,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
}
