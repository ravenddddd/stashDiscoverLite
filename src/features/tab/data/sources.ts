/**
 * The tab's data: the catalog read and its filtering.
 *
 * Nothing here renders; repainting goes through `runtime.ts`. No box request
 * happens here — the catalog already holds everything the tab and the modal
 * show.
 */
import type { BoxScene } from "@/api/box-types";
import { sortMissingScenes } from "@/data/scenes";
import { dpIgnore } from "@/stores/ignore";
import { sessionState as _state } from "@/features/tab/state/session";
import { loadCatalogTab } from "./catalog-tab";
import type { MissingSceneItem } from "./catalog-tab";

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
    _state.allLoaded = true;
    sortCachedMissing();
    return true;
  } catch (error) {
    console.warn("[SDR] catalog read failed, falling back to sources:", error);
    return false;
  }
}

/**
 * True when the scene is on the ignore list.
 *
 * The store answers this per film now (`state`), which is also what makes an
 * ignore written on one source hide the film on the others. The local mirror
 * is the fallback for an item that came from somewhere else.
 */
export function isItemIgnored(item: MissingSceneItem): boolean {
  if (item.state) return item.state === "ignored";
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
