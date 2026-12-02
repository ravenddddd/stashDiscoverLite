/**
 * The tab's data: the stream read and its local filtering.
 *
 * Only one source is shown at a time (the tab is about the entity on Stash's
 * own page), and the list is the source's filmography minus what the library
 * already owns. The catalog filters ownership, decisions, search and order;
 * this module only drops the reader's own ignored scenes.
 */
import { catalogScenes } from "@/api/catalog";
import { prefetchImages } from "@/lib/image-cache";
import { sortMissingScenes } from "@/data/scenes";
import { sortNeedsCache } from "@/config/sort";
import { filterFromPage, filterNeedsCache } from "@/ui/scene-filter/host";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import {
  setCachedOnly,
  setReleasedValues,
  setSceneStateValues,
} from "@/ui/scene-filter/criteria";
import { isIgnored, kindOf, markedAt } from "@/stores/decisions";
import { sessionState as _state } from "@/features/tab/state/session";
import {
  type CatalogTabPage,
  catalogRowToScene,
  loadCatalogTabPage,
} from "./catalog-tab";
import type { MissingSceneItem } from "./catalog-tab";

/** The tab's sort as the shared model sees it. */
function tabSort() {
  return {
    key: _state.sortKey,
    dir: _state.sortDir === "ASC" ? ("asc" as const) : ("desc" as const),
  };
}

/**
 * Whether the sort needs stored rows: the entity stream is date-descending
 * only, so every other order makes the tab read the cache.
 */
export function tabSortImplied(): boolean {
  return sortNeedsCache("newest", tabSort());
}

/**
 * The criteria as the backend reads them.
 *
 * The model is rebuilt from the address's encoded entries on every read, with
 * the toolbar's three choices read back off it: it is a handful of plain
 * objects, and keeping a live model in the session would give the tab two
 * sources of truth for the same filter.
 */
export function tabCriteria(): Record<string, unknown> {
  // The address's criteria are the list's whole filter; the toolbar's three
  // choices are read back off the same model, so a badge read that runs
  // before the tab's controller has seeded them still asks for this list.
  let model = filterFromPage(
    { criteria: _state.criteria },
    FilmListFilterOptions
  );
  model = setReleasedValues(model, _state.releasedOnly ? ["released"] : []);
  model = setSceneStateValues(model, [_state.sceneState]);
  model = setCachedOnly(model, tabCacheOnly());
  return model.makeFilter();
}

/**
 * Cache-only in use: the reader's pick, or a sort/search/criteria needing
 * local rows. A criterion cannot be asked of the source, so it forces the
 * same read mode the search and a stored-rows sort do.
 */
export function tabCacheOnly(): boolean {
  return (
    _state.cacheOnly ||
    tabSortImplied() ||
    !!(_state.searchQuery || "").trim() ||
    filterNeedsCache({ criteria: _state.criteria })
  );
}

/** A deterministic rank for one key and seed (FNV-1a, seed mixed twice). */
function shuffleRank(key: string, seed: number): number {
  const mixed = seed >>> 0;
  let hash = (2166136261 ^ mixed) >>> 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = Math.imul(hash ^ key.charCodeAt(index), 16777619) >>> 0;
  }
  return Math.imul(hash ^ mixed, 16777619) >>> 0;
}

/** Re-sorts the cache by the current key and direction. */
export function sortCachedMissing(): void {
  if (_state.sortKey === "date") {
    sortMissingScenes(_state.cachedMissing, _state.sortDir);
    return;
  }
  const asc = _state.sortDir === "ASC";
  const turn = asc ? 1 : -1;
  const seed = _state.sortSeed;
  _state.cachedMissing.sort((a, b) => {
    if (_state.sortKey === "random") {
      return (
        (shuffleRank(`${a.endpoint}:${String(a.scene.id ?? "")}`, seed) -
          shuffleRank(`${b.endpoint}:${String(b.scene.id ?? "")}`, seed)) *
        turn
      );
    }
    if (_state.sortKey === "marked") {
      const av = markedAt(a.endpoint, String(a.scene.id ?? ""));
      const bv = markedAt(b.endpoint, String(b.scene.id ?? ""));
      if (!av || !bv) {
        if (!av && !bv) return 0;
        return av ? -1 : 1;
      }
      return (av - bv) * turn;
    }
    if (_state.sortKey === "duration") {
      return ((a.scene.duration || 0) - (b.scene.duration || 0)) * turn;
    }
    if (
      _state.sortKey === "tag_count" ||
      _state.sortKey === "performer_count"
    ) {
      const count = (item: MissingSceneItem): number =>
        _state.sortKey === "tag_count"
          ? (item.scene.tags?.length ?? 0)
          : (item.scene.performers?.length ?? 0);
      return (count(a) - count(b)) * turn;
    }
    const pick = (item: MissingSceneItem): string =>
      _state.sortKey === "studio"
        ? String(item.scene.studio?.name ?? "")
        : _state.sortKey === "title"
          ? String(item.scene.title || item.scene.code || "")
          : String(item.scene.code ?? "");
    const av = pick(a);
    const bv = pick(b);
    if (!av || !bv) {
      if (!av && !bv) return 0;
      return av ? -1 : 1;
    }
    return av.localeCompare(bv) * turn;
  });
}

/** The catalog filter that names one entity's ids of each kind. */
const ENTITY_FILTERS: Record<
  string,
  (stashIds: string[]) => Record<string, string[]>
> = {
  performer: (stashIds) => ({ performer_ids: stashIds }),
  studio: (stashIds) => ({ studio_ids: stashIds }),
  tag: (stashIds) => ({ tag_ids: stashIds }),
};

/** The selected box and the entity's ids on it, or null. */
function target(): {
  box: (typeof _state.queryBoxes)[number];
  stashIds: string[];
} | null {
  const box = _state.queryBoxes[0];
  if (!box) return null;
  const stashIds = _state.boxStashIds[box.endpoint];
  if (!stashIds?.length) return null;
  return { box, stashIds };
}

/**
 * Load one page of the entity's stream into the session.
 *
 * `quick` is the first paint: the store's rows without the ownership mirror or
 * the source walk. It never claims completeness — the fresh read that follows
 * decides that, and would otherwise short-circuit on `tabComplete`.
 */
export async function loadTabPage(
  page: number,
  opts: { quick?: boolean } = {}
): Promise<boolean> {
  const quick = opts.quick === true;
  const found = target();
  if (!found) return false;
  // Already local: the page is a slice of the list in memory, and a stream
  // read would replace that list with this one page (the "1-40 of 40" bug).
  if (_state.tabComplete && !quick) return true;
  const offset = Math.max(0, (page - 1) * _state.perPage);
  const wasComplete = _state.tabComplete;
  const storeOnly = tabCacheOnly();
  const result = await loadCatalogTabPage({
    box: found.box,
    entityType: _state.entityType,
    stashIds: found.stashIds,
    offset,
    limit: _state.perPage,
    sceneState: _state.sceneState,
    releasedOnly: _state.releasedOnly,
    cacheOnly: storeOnly,
    sort: _state.sortKey,
    direction: _state.sortDir === "ASC" ? "asc" : "desc",
    seed: _state.sortSeed,
    q: _state.searchQuery || undefined,
    criteria: tabCriteria(),
    quick,
  });
  // Completeness is claimed only after the whole list is in hand: the read
  // alone says the stream is stored, and `loadTabAll` below fetches the rows.
  const completing = !quick && result.complete && !wasComplete;
  applyPage(result, quick, storeOnly, completing);
  // A page past the rows this list holds: go back to the page that had them
  // and stop offering this one — but only when the source said the list ends
  // there. A page can also come back empty because the local filters (owned
  // rows, ignored entities) took every row of it out, and treating that as
  // the ceiling was the "1-40 … then of 40" bug; the backend walks a few
  // extra source pages for the requested slice before it answers.
  if (!quick && offset > 0 && result.items.length === 0 && result.ended) {
    // The list ends at the rows this read can answer, not at the page
    // boundary it was asked for, and the empty answer already says where the
    // last rows are: jump straight there instead of walking back a page at a
    // time (each step is a full plugin op, mirrors and all).
    _state.tabCeiling = result.count;
    const lastPage = Math.max(1, Math.ceil(result.count / _state.perPage));
    if (lastPage < page) await loadTabPage(lastPage);
    return true;
  }
  prefetchImages(
    result.items.map((item) => (item.images?.[0] as { url?: string })?.url)
  );
  // This read can be the one that finishes the stream: the source's last
  // page came back short, so every page is stored. The tab then filters and
  // sorts the whole list locally — but this request only brought back the one
  // page it asked for, and the local total would be that page's length (the
  // symptom was "1-40 of 40" on the fifth page of a 210-scene filmography).
  if (completing) {
    try {
      await loadTabAll();
      _state.tabComplete = true;
    } catch (error) {
      // Without the whole list the stream mode is the honest one to keep.
      _state.tabComplete = false;
      throw error;
    }
  }
  return true;
}

function applyPage(
  result: CatalogTabPage,
  quick = false,
  storeOnly = false,
  deferComplete = false
): void {
  _state.cachedMissing = result.items;
  _state.tabTotal = result.total;
  // The quick paint does not vouch for completeness — the fresh read decides
  // it — and a completing read claims it only once `loadTabAll` has the rows:
  // claiming it here would draw a one-page pager for the duration of a read.
  _state.tabComplete = quick || deferComplete ? false : result.complete;
  // The entity's stored rows, not the response's `stored` — a cached-mode
  // read reports the matching count there, and the reach's bound needs the
  // row count the store holds.
  const storedRows = Number(result.rows);
  _state.tabStored =
    Number.isFinite(storedRows) && storedRows > 0 ? storedRows : result.stored;
  // The read mode the pager's reach follows: a store-only list never asks
  // the source, so its reach is the rows this read matched.
  _state.tabStoreOnly = storeOnly;
  _state.tabFetchedAt = result.fetchedAt;
  // The status line's count: the rows this read answered for, which is what
  // the filter and the pager above it describe.
  _state.filteredCount = result.count;
  applyOwned(result.owned);
  if (!_state.tabComplete) sortCachedMissing();
}

/**
 * What this read said about the library's ownership.
 *
 * The count rode on the same read as the "missing" rows, so it is either a
 * number from the same moment or unknowable — never a stale number presented
 * as current. A failed read of Stash's database leaves the pager on the rows
 * this read answered and marks the total uncertain (`?`).
 */
function applyOwned(
  owned: { ok: boolean; detail: string; ownedCount: number } | null
): void {
  if (!owned) return;
  _state.tabOwnedFailed = !owned.ok;
  if (owned.ok) {
    _state.tabOwned = owned.ownedCount;
    _state.tabOwnedKnown = true;
    return;
  }
  // The last pass's number belongs to the last pass: with the mirror
  // unreadable, the reach is the rows this read answered, not an old count.
  _state.tabOwned = 0;
  _state.tabOwnedKnown = false;
}

/**
 * Confirm the head of this entity's list, without reading a page for it.
 *
 * Opening the tab is the moment a reader would notice a new release, and
 * paged mode reads nothing at that point. One stream read answers it: the
 * server re-reads the head only when the refresh interval has run out, so this
 * costs a source request at most once per interval and a local op the rest of
 * the time. Returns true when the head was re-read and the list on screen is
 * now out of date.
 */
export async function confirmTabHead(): Promise<boolean> {
  if (_state.pageLoading) return false;
  const found = target();
  if (!found) return false;
  const result = await loadCatalogTabPage({
    box: found.box,
    entityType: _state.entityType,
    stashIds: found.stashIds,
    offset: 0,
    limit: _state.perPage,
    sceneState: _state.sceneState,
    releasedOnly: _state.releasedOnly,
    cacheOnly: tabCacheOnly(),
    sort: _state.sortKey,
    direction: _state.sortDir === "ASC" ? "asc" : "desc",
    seed: _state.sortSeed,
    q: _state.searchQuery || undefined,
    criteria: tabCriteria(),
  });
  if (!result.refreshed) return false;
  // The head moved: everything the counters say came with it.
  applyOwned(result.owned);
  _state.tabTotal = result.total;
  _state.tabStored = result.stored;
  _state.tabFetchedAt = result.fetchedAt;
  _state.tabComplete = result.complete;
  _state.filteredCount = result.count;
  return true;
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
      found.stashIds
    ),
    missingOnly: true,
    q: _state.searchQuery || undefined,
    // The dialog's criteria are part of the list: the page read that just
    // completed was the filtered one, and reading the whole list without them
    // would replace it with the unfiltered filmography.
    criteria: tabCriteria(),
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
  // The status line's count comes from this read too: the filter that just
  // changed is the one the server answered for, and the local list is exactly
  // that answer.
  _state.filteredCount = result.count;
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

/** The decision a row carries: the read's own answer first, then the store. */
function kindOfItem(item: MissingSceneItem): "wanted" | "ignored" | null {
  if (item.state === "wanted" || item.state === "ignored") return item.state;
  const endpoint = String(item.endpoint ?? item.box?.endpoint ?? "");
  return kindOf(endpoint, String(item.scene?.id ?? ""));
}

/**
 * Whether a row belongs to the current filter.
 *
 * The server already filtered the read; this is about rows the page is still
 * holding. A decision written from the modal updates the store before the
 * next read, and the card has to leave now for the click to feel landed.
 */
function matchesState(item: MissingSceneItem): boolean {
  const kind = kindOfItem(item);
  if (_state.sceneState === "wanted") return kind === "wanted";
  if (_state.sceneState === "ignored") return kind === "ignored";
  return kind === null;
}

/**
 * The scenes the current view shows.
 *
 * The server already applied the ownership, decision and search filters (the
 * search is a stored-rows read, see `tabCacheOnly`), so only the reader's own
 * ignore records are left to drop.
 */
export function getFilteredMissing(): MissingSceneItem[] {
  return _state.cachedMissing.filter(matchesState);
}

/** The pager's total: the source's count minus what the library owns. */
export function missingTotal(): number {
  if (_state.tabComplete) {
    return getFilteredMissing().length;
  }
  // A decision filter narrows the list, and only the read knows how far: the
  // source's total minus owned still counts rows the filter took out. A
  // store-only read (search, criteria, the cache switch, a stored-rows sort)
  // is the same question: it never asks the source, so its reach is the rows
  // it matched in the store.
  if (_state.sceneState !== "normal" || _state.tabStoreOnly) {
    return _state.filteredCount;
  }
  // Without an owned count the source's total says nothing about this list:
  // `total - 0` would read as "the library owns nothing" and turn a one-row
  // list into "1 of 800". The read's own count is the honest reach then.
  let base = _state.filteredCount;
  if (_state.tabOwnedKnown) {
    // The source's count is only as fresh as the last head check, so it may
    // lag behind rows another path (Sync) has just stored. It can only ever
    // be a lower bound on what the list holds: taking the larger of the two
    // keeps the last page reachable when the count has not caught up.
    const reach = Math.max(
      0,
      _state.tabTotal - _state.tabOwned,
      _state.filteredCount
    );
    // The store cannot answer more than it holds plus the rows it has not
    // stored yet. Without this bound, ignored entities and undated rows —
    // already taken out of the stored ones — kept the reach at the source's
    // whole count: "1-40 of ~1,098" over a list that ends at 575.
    const unstored = Math.max(
      0,
      _state.tabTotal - (Number(_state.tabStored) || 0)
    );
    base = Math.min(reach, _state.filteredCount + unstored);
  }
  // A read past the end proved where this list stops; keep the reach there
  // until the tab is opened again.
  return _state.tabCeiling === null ? base : Math.min(base, _state.tabCeiling);
}

/** The pages the list has, once every page is known. */
export function missingPageCount(): number {
  if (_state.tabComplete) {
    return Math.max(1, Math.ceil(_state.cachedMissing.length / _state.perPage));
  }
  return Math.max(1, Math.ceil(missingTotal() / _state.perPage));
}

/**
 * The pages the list can answer right now: what a jump may open without
 * asking the source for more (native's list has the whole result; this one
 * fills in).
 *
 * The number is the rows this read matched — the *missing* ones — not every
 * row stored for the entity: an owned row is stored too, but it is not rows
 * of this list, and treating it as such offered pages that could only come
 * back empty after a long source walk.
 */
export function knownPageCount(): number {
  if (_state.tabComplete) {
    return missingPageCount();
  }
  return Math.min(
    missingPageCount(),
    Math.max(1, Math.ceil(_state.filteredCount / _state.perPage))
  );
}
