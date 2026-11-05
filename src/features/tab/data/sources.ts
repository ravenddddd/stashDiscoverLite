/**
 * The tab's data: the catalog read, its filtering, and the one box request it
 * still makes (scene detail, when the modal opens).
 *
 * Nothing here renders; repainting goes through `runtime.ts`.
 */
import { BOX_SCENE_DETAIL_FIELDS } from "@/api/box-fields";
import { callBoxGQL } from "@/api/boxes";
import type { BoxScene } from "@/api/box-types";
import { type StashBox, boxKey } from "@/config/boxes";
import { isSceneOwned as sceneOwnedIn, sortMissingScenes } from "@/data/scenes";
import { dpIgnore } from "@/stores/ignore";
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

/** Re-sorts the cache by release date in the current direction. */
export function sortCachedMissing(): void {
  sortMissingScenes(_state.cachedMissing, _state.sortDir);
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
