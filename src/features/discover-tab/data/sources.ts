/**
 * The tab's data: the stream read and the paging machine behind it.
 *
 * Only one source is shown at a time (the tab is about the entity on Stash's
 * own page), and the list is the source's filmography minus what the library
 * already owns. The query carries the criteria; the shared surface applies the
 * decision criterion to the rows it paints.
 */
import { prefetchImages } from "@/lib/image-cache";
import { imageRef } from "@/data/image-ref";
import { sortItems } from "@/lib/sort-items";
import type { PagedApply } from "@/data/paged-list";
import type { EntityWorksQuery } from "@/data/entity-works-query";
import { EntityWorksList } from "@/data/entity-works-list";
import type { OwnedStatus } from "@/data/catalog-rows";
import { sortNeedsCache } from "@/config/sort";
import { filterFromPage, filterNeedsCache } from "@/features/filter/host";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import {
  cachedOnlyOf,
  includeOwnedOf,
  setCachedOnly,
} from "@/features/filter/criteria";
import { markedAt } from "@/stores/decisions";
import { sessionState } from "@/features/discover-tab/state/session";
import { syncTabUrl } from "@/features/discover-tab/state/url";
import type { EntityWorksPage } from "@/data/entity-works";
import { clampStreamPageSize, pageSize } from "@/features/core/state";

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
 * Re-sorts the cache by the current key and direction.
 *
 * Every key uses the shared `sortItems`, so the tab cannot drift from the
 * orders the Discover lists use.
 */
export function sortCachedMissing(): void {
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

/** The shared page size at the tab's stream bound. */
function tabPerPage(): number {
  return clampStreamPageSize(pageSize());
}

/**
 * The tab's query, with the session's current read options. The criterion is
 * the read's truth; the toolbar's scalar is only what it can draw (see
 * `includeOwnedForRead`).
 */
function tabQuery(found: {
  box: (typeof sessionState.queryBoxes)[number];
  stashIds: string[];
}): EntityWorksQuery {
  const sort = tabSort();
  return {
    box: found.box,
    entityType: sessionState.entityType,
    stashIds: found.stashIds,
    perPage: tabPerPage(),
    sort: sort.key,
    direction: sort.dir,
    seed: sessionState.sortSeed,
    q: sessionState.searchQuery || undefined,
    criteria: tabCriteria(),
    includeOwned: includeOwnedForRead(),
    stream: true,
  };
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
export const tabPages = new EntityWorksList({
  query: () => {
    const found = tabTarget();
    return found ? tabQuery(found) : null;
  },
  page: () => sessionState.currentPage,
  setPage: (page) => {
    sessionState.currentPage = page;
    syncTabUrl();
  },
  perPage: () => tabPerPage(),
  apply: applyPagedPage,
  onStatus: (status) => {
    // A blocking read starts with a clean notice strip: the previous failure
    // belongs to the page the reader has just left.
    if (status.loading && sessionState.loadError) sessionState.loadError = "";
    if (sessionState.pageLoading !== status.loading) {
      sessionState.pageLoading = status.loading;
    }
    if (sessionState.refreshing !== status.refreshing) {
      sessionState.refreshing = status.refreshing;
      if (status.refreshing && sessionState.refreshFailed) {
        sessionState.refreshFailed = false;
      }
    }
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
function applyPagedPage(result: EntityWorksPage, meta: PagedApply): boolean {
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
  if (meta.quick && result.items.length > 0) {
    sessionState.viewState = "content";
  }
  applyOwned(result.owned);
  return true;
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

/** The pager's total: the read's window answered it. */
export function missingTotal(): number {
  return tabPages.numbers().total;
}

/** The pages the list has, once every page is known. */
export function missingPageCount(): number {
  return tabPages.totalPages();
}
