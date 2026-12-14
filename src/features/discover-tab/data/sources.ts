/**
 * The tab's data: the stream read and its local filtering.
 *
 * Only one source is shown at a time (the tab is about the entity on Stash's
 * own page), and the list is the source's filmography minus what the library
 * already owns. The catalog filters ownership, decisions, search and order;
 * this module only drops the reader's own ignored scenes.
 */
import { prefetchImages } from "@/lib/image-cache";
import { imageRef } from "@/data/image-ref";
import { sortItems } from "@/lib/sort-items";
import { PagedList, type PagedApply } from "@/data/paged-list";
import { streamSceneWindow, type SceneWindowSource } from "@/data/scene-window";
import type { OwnedStatus } from "@/data/catalog-rows";
import { sortScenesInPlace } from "@/data/scenes";
import { sortNeedsCache } from "@/config/sort";
import { filterFromPage, filterNeedsCache } from "@/features/filter/host";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import {
  cachedOnlyOf,
  criterionValuesOf,
  includeOwnedOf,
  setCachedOnly,
} from "@/features/filter/criteria";
import { isIgnored, decisionKindOf, markedAt } from "@/stores/decisions";
import { sessionState } from "@/features/discover-tab/state/session";
import { syncTabUrl } from "@/features/discover-tab/state/url";
import type { EntityWorkItem, EntityWorksPage } from "@/data/entity-works";

/** The tab's sort as the shared model sees it. */
function tabSort() {
  return {
    key: sessionState.sortKey,
    dir: sessionState.sortDir === "ASC" ? ("asc" as const) : ("desc" as const),
  };
}

/**
 * Whether the sort needs stored rows: the entity stream is date-descending
 * only, so every other order makes the tab read the cache.
 */
function tabSortImplied(): boolean {
  return sortNeedsCache("newest", tabSort());
}

/**
 * The criteria as the backend reads them.
 *
 * The address's entries are the list's whole filter. The toolbar's three
 * choices are a display over it, not a second copy: re-encoding them here
 * collapsed multi-valued sets (`["upcoming"]` became "both ends", a
 * two-state selection became its first value) and silently re-added a cache
 * scope the reader had just removed.
 */
export function tabCriteria(): Record<string, unknown> {
  const model = filterFromPage(
    { criteria: sessionState.criteria },
    FilmListFilterOptions
  );
  // A stored-rows sort or search is answered from the cache; the server has to
  // see that scope, or it walks the source and then drops both fields.
  return (tabCacheOnly() ? setCachedOnly(model, true) : model).makeFilter();
}

/**
 * Cache-only in use: the criterion, or a sort/search/other criterion needing
 * local rows. A criterion cannot be asked of the source, so it forces the
 * same read mode the search and a stored-rows sort do.
 */
export function tabCacheOnly(): boolean {
  return (
    cachedOnlyOf(
      filterFromPage({ criteria: sessionState.criteria }, FilmListFilterOptions)
    ) ||
    tabSortImplied() ||
    !!(sessionState.searchQuery || "").trim() ||
    filterNeedsCache({ criteria: sessionState.criteria })
  );
}

/**
 * The library half the read asks for, from the criteria.
 *
 * The toolbar's switch is a display over the criterion: when it cannot draw
 * the criterion's shape it shows its last (or saved) value, and reading that
 * value as `missing_only` while the criterion asks for the owned half made
 * every row fail both clauses — an empty list. The criterion is the truth;
 * an absent one is both halves, as the server reads it.
 */
export function includeOwnedForRead(): boolean {
  return includeOwnedOf(
    filterFromPage({ criteria: sessionState.criteria }, FilmListFilterOptions)
  );
}

/**
 * The decision states the list asks for, or null for every state.
 *
 * Same rule as the library half: a multi-valued criterion is one the toolbar
 * can only display as a single word, and filtering the rows by that word
 * dropped the set's other states. Absent (or unknown) values mean every
 * state, which is what the server answers too.
 */
export function sceneStateSet(): ReadonlySet<string> | null {
  const values =
    criterionValuesOf(
      filterFromPage(
        { criteria: sessionState.criteria },
        FilmListFilterOptions
      ),
      "scene_state"
    ) ?? [];
  const named = values.filter(
    (value) => value === "normal" || value === "wanted" || value === "ignored"
  );
  return named.length ? new Set(named) : null;
}

/**
 * Re-sorts the cache by the current key and direction.
 *
 * The date key keeps `sortScenesInPlace`' rule (rows with no date last in
 * either direction); every other key is the shared `sortItems`, so the tab
 * cannot drift from the orders the Discover lists use.
 */
export function sortCachedMissing(): void {
  if (sessionState.sortKey === "date") {
    sortScenesInPlace(sessionState.cachedMissing, sessionState.sortDir);
    return;
  }
  sessionState.cachedMissing = sortItems(
    sessionState.cachedMissing,
    tabSort(),
    (item) =>
      markedAt(String(item.endpoint ?? ""), String(item.scene?.id ?? ""))
  );
}

/**
 * The selected box and the entity's ids on it, or null.
 *
 * The tab's target is one entity on one source: the read, the scan actions
 * and the picker scope all start from it.
 */
export function tabTarget(): {
  box: (typeof sessionState.queryBoxes)[number];
  stashIds: string[];
} | null {
  const box = sessionState.queryBoxes[0];
  if (!box) return null;
  const stashIds = sessionState.boxStashIds[box.endpoint];
  if (!stashIds?.length) return null;
  return { box, stashIds };
}

/**
 * The read the window answers: source, entity, page size, order, search and
 * criteria. A change here is a different list, and its window is a new read's
 * to answer — not one a stored page turn may carry over.
 */
function windowKey(found: {
  box: (typeof sessionState.queryBoxes)[number];
  stashIds: string[];
}): string {
  return [
    found.box.endpoint,
    [...found.stashIds].sort().join(","),
    sessionState.perPage,
    sessionState.sortKey,
    sessionState.sortDir,
    String(sessionState.sortSeed),
    sessionState.searchQuery || "",
    includeOwnedForRead() ? "owned" : "missing",
    JSON.stringify(tabCriteria()),
  ].join("|");
}

/** The tab's stream source, with the session's current read options. */
function tabStream(found: {
  box: (typeof sessionState.queryBoxes)[number];
  stashIds: string[];
}): SceneWindowSource {
  return streamSceneWindow({
    box: found.box,
    entityType: sessionState.entityType,
    stashIds: found.stashIds,
    perPage: sessionState.perPage,
    sort: sessionState.sortKey,
    direction: sessionState.sortDir === "ASC" ? "asc" : "desc",
    seed: sessionState.sortSeed,
    q: sessionState.searchQuery || undefined,
    criteria: tabCriteria(),
    // The criterion is the read's truth; the toolbar's scalar is only what it
    // can draw (see `includeOwnedForRead`).
    includeOwned: includeOwnedForRead(),
  });
}

/**
 * The tab's page machine.
 *
 * One read at a time, a click made while it runs queued, the page it lands on
 * written to the address, and the window it answered mirrored into the
 * session for the pager, the toolbar and the badge. The machine decides when a
 * turn is a store read (the whole list is stored and nothing changed) and when
 * an empty page is the source's end rather than the filters'.
 */
export const tabPages = new PagedList<EntityWorksPage>({
  signature: () => {
    const found = tabTarget();
    return found ? windowKey(found) : "";
  },
  page: () => sessionState.currentPage,
  setPage: (page) => {
    sessionState.currentPage = page;
    syncTabUrl();
  },
  perPage: () => sessionState.perPage,
  read: (page, options) => {
    const found = tabTarget();
    if (!found) throw new Error("the tab has no source to read");
    return tabStream(found).read(page, options);
  },
  apply: applyPagedPage,
  loading: (loading) => {
    // A blocking read starts with a clean notice strip: the previous failure
    // belongs to the page the reader has just left.
    if (loading) sessionState.loadError = "";
    sessionState.pageLoading = loading;
  },
  error: (failure) => {
    console.error("[SDL] page read failed:", failure);
    sessionState.loadError =
      (failure as Error | null)?.message ?? String(failure);
  },
});

/**
 * Store what a read answered.
 *
 * A head check updates the numbers without replacing the rows; a stored turn
 * and a quick paint keep the window the machine already had. The window itself
 * lives in the machine; the pager helpers below read it there.
 */
function applyPagedPage(result: EntityWorksPage, meta: PagedApply): void {
  if (meta.rows) {
    sessionState.cachedMissing = result.items;
    sortCachedMissing();
    prefetchImages(
      result.items.map((item) =>
        imageRef(
          "cover",
          item.endpoint,
          item.scene.id,
          item.scene.images?.[0]?.url
        )
      )
    );
  }
  sessionState.filteredCount = result.count;
  sessionState.tabFetchedAt = result.fetchedAt;
  applyOwned(result.owned);
}

/**
 * What this read said about the library's ownership.
 *
 * The count rode on the same read as the "missing" rows, so it is either a
 * number from the same moment or unknowable — never a stale number presented
 * as current. A failed read of Stash's database leaves the pager on the rows
 * this read answered and marks the total uncertain (`?`).
 */
function applyOwned(owned: OwnedStatus | null): void {
  if (!owned) return;
  // The reach already accounted for the owned count server-side; the tab only
  // keeps whether the count was readable, for the index's `?`.
  sessionState.tabOwnedFailed = !owned.ok;
}

/**
 * True when the scene is on the ignore list.
 *
 * The catalog answers per row (`state`), so an ignore written anywhere on the
 * page is visible here; the decisions store is the fallback for an item built
 * from a row that has not been read back yet.
 */
export function isItemIgnored(item: EntityWorkItem): boolean {
  if (item.state) return item.state === "ignored";
  const endpoint = item.endpoint ?? item.box?.endpoint;
  return isIgnored(String(endpoint ?? ""), String(item.scene?.id ?? ""));
}

/** The decision a row carries: the read's own answer first, then the store. */
function decisionKindOfItem(item: EntityWorkItem): "wanted" | "ignored" | null {
  if (item.state === "wanted" || item.state === "ignored") return item.state;
  const endpoint = String(item.endpoint ?? item.box?.endpoint ?? "");
  return decisionKindOf(endpoint, String(item.scene?.id ?? ""));
}

/**
 * The scenes the current view shows.
 *
 * The server already applied the ownership, decision and search filters (the
 * search is a stored-rows read, see `tabCacheOnly`), so only the reader's own
 * ignore records are left to drop. The decision filter is the criterion's
 * set, not the toolbar's one-word display of it: re-filtering by that word
 * dropped the states a frozen control cannot show.
 */
export function getFilteredMissing(
  states: ReadonlySet<string> | null = sceneStateSet()
): EntityWorkItem[] {
  if (!states) return sessionState.cachedMissing;
  return sessionState.cachedMissing.filter((item) =>
    states.has(decisionKindOfItem(item) ?? "normal")
  );
}

/** The pager's total: the read's window answered it. */
export function missingTotal(): number {
  return tabPages.numbers().total;
}

/** The pages the list has, once every page is known. */
export function missingPageCount(): number {
  return tabPages.totalPages();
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
  return tabPages.knownPages();
}
