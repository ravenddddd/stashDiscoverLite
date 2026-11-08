/**
 * The tab's data: the stream read and its local filtering.
 *
 * Only one source is shown at a time (the tab is about the entity on Stash's
 * own page), and the list is the source's filmography minus what the library
 * already owns. The catalog filters ownership and decisions; this module only
 * applies the search query, and only once the whole list is stored.
 */
import type { BoxScene } from "@/api/box-types";
import { catalogScenes } from "@/api/catalog";
import { prefetchImages } from "@/lib/image-cache";
import { sortMissingScenes } from "@/data/scenes";
import { isIgnored } from "@/stores/decisions";
import { sessionState as _state } from "@/features/tab/state/session";
import {
  type CatalogTabPage,
  catalogRowToScene,
  loadCatalogTabPage,
} from "./catalog-tab";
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

/** The catalog filter that names one entity of each kind. */
const ENTITY_FILTERS: Record<
  string,
  (stashId: string) => {
    performer?: string;
    studio?: string;
    tag?: string;
  }
> = {
  performer: (stashId) => ({ performer: stashId }),
  studio: (stashId) => ({ studio: stashId }),
  tag: (stashId) => ({ tag: stashId }),
};

/** The selected box and the entity's id on it, or null. */
function target(): {
  box: (typeof _state.queryBoxes)[number];
  stashId: string;
} | null {
  const box = _state.queryBoxes[0];
  if (!box) return null;
  const stashId = _state.boxStashIds[box.endpoint];
  if (!stashId) return null;
  return { box, stashId };
}

/** Load one page of the entity's stream into the session. */
export async function loadTabPage(page: number): Promise<boolean> {
  const found = target();
  if (!found) return false;
  // Already local: the page is a slice of the list in memory, and a stream
  // read would replace that list with this one page (the "1-40 of 40" bug).
  if (_state.tabComplete) return true;
  const offset = Math.max(0, (page - 1) * _state.perPage);
  const wasComplete = _state.tabComplete;
  const result = await loadCatalogTabPage({
    box: found.box,
    entityType: _state.entityType,
    stashId: found.stashId,
    offset,
    limit: _state.perPage,
    showIgnored: _state.showIgnored,
    releasedOnly: _state.releasedOnly,
  });
  applyPage(result);
  prefetchImages(
    result.items.map((item) => (item.images?.[0] as { url?: string })?.url)
  );
  // This read can be the one that finishes the stream: the source's last
  // page came back short, so every page is stored. The tab then filters and
  // sorts the whole list locally — but this request only brought back the one
  // page it asked for, and the local total would be that page's length (the
  // symptom was "1-40 of 40" on the fifth page of a 210-scene filmography).
  if (result.complete && !wasComplete) {
    try {
      await loadTabAll();
    } catch (error) {
      // Without the whole list the stream mode is the honest one to keep.
      _state.tabComplete = false;
      throw error;
    }
  }
  return true;
}

function applyPage(result: CatalogTabPage): void {
  _state.cachedMissing = result.items;
  _state.tabTotal = result.total;
  _state.tabComplete = result.complete;
  _state.tabStored = result.stored;
  _state.tabPages = result.pages;
  _state.tabFetchedAt = result.fetchedAt;
  _state.hiddenIgnored = result.hiddenIgnored;
  if (!_state.tabComplete) sortCachedMissing();
}

/**
 * Load the whole entity list for the local mode: after a full scan the tab
 * filters and sorts in SQL, so the UI can too. Only called once `complete`.
 */
export async function loadTabAll(): Promise<boolean> {
  const found = target();
  if (!found) return false;
  const result = await catalogScenes({
    endpoint: found.box.endpoint,
    ...(ENTITY_FILTERS[_state.entityType] ?? ENTITY_FILTERS.performer!)(
      found.stashId
    ),
    missingOnly: true,
    includeIgnored: _state.showIgnored,
    releasedOnly: _state.releasedOnly,
    limit: 0,
  });
  _state.cachedMissing = result.scenes.map((row) => ({
    box: found.box,
    boxName: found.box.name || found.box.endpoint,
    endpoint: found.box.endpoint,
    scene: catalogRowToScene(row),
    images: (row.images ?? []).map((url) => ({ url, type: "image" })),
    shotsStatus: row.shots_status ?? "",
    state: row.state ?? "none",
    key: row.key,
  }));
  _state.hiddenIgnored = result.hidden_ignored ?? 0;
  sortCachedMissing();
  return true;
}

/**
 * True when the scene is on the ignore list.
 *
 * The catalog answers per row (`state`), so an ignore written anywhere on the
 * page is visible here; the decisions store is the fallback for an item built
 * from a row that has not been read back yet.
 */
export function isItemIgnored(item: MissingSceneItem): boolean {
  if (item.state) return item.state === "ignored";
  const endpoint = item.endpoint ?? item.box?.endpoint;
  return isIgnored(String(endpoint ?? ""), String(item.scene?.id ?? ""));
}

/**
 * The scenes the current view shows.
 *
 * In the paged mode (the list is not fully stored) the server already returned
 * one page with the ownership and ignore filters applied, so the search only
 * runs in the local mode — filtering a page would be a lie about the count.
 */
export function getFilteredMissing(): MissingSceneItem[] {
  const local = _state.tabComplete;
  const base = _state.showIgnored
    ? _state.cachedMissing
    : _state.cachedMissing.filter((item) => !isItemIgnored(item));
  const query = local ? (_state.searchQuery || "").trim().toLowerCase() : "";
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

/** The pager's total: the source's count minus what the library owns. */
export function missingTotal(): number {
  if (_state.tabComplete) {
    return getFilteredMissing().length;
  }
  return Math.max(0, _state.tabTotal - _state.tabOwned);
}

/** The pages the list has, once every page is known. */
export function missingPageCount(): number {
  if (_state.tabComplete) {
    return Math.max(1, Math.ceil(_state.cachedMissing.length / _state.perPage));
  }
  return Math.max(1, Math.ceil(missingTotal() / _state.perPage));
}

/**
 * The pages the stored rows cover whole: what a jump may open without asking
 * the source for more (native's list has the whole result; this one fills in).
 */
export function knownPageCount(): number {
  if (_state.tabComplete) {
    return missingPageCount();
  }
  return Math.min(
    missingPageCount(),
    Math.max(1, Math.floor(_state.tabStored / _state.perPage))
  );
}
