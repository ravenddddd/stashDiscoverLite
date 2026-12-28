/**
 * Writes one parsed address into `pageState`, and says what changed.
 *
 * The caller owns the consequences: which lists have to be read again, and
 * whether the view itself switched. Keeping the flags here is what lets the
 * router's effect and the polling fallback share one implementation — they
 * used to drift because each compared the old state by hand.
 */
import { sameSort } from "@/config/sort";
import { pageState } from "@/features/core/state";
import type { Address } from "./read";

export interface AddressChanges {
  /** The address names another view; the caller switches and reads it. */
  viewChanged: boolean;
  pageChanged: boolean;
  sourceChanged: boolean;
  sortChanged: boolean;
  searchChanged: boolean;
  searchByChanged: boolean;
  criteriaChanged: boolean;
  /** The performers view's own list, sort or seed. */
  performerChanged: boolean;
  /** Any entity page's tab switched (another tab is another list). */
  tabChanged: boolean;
  /** The address's performer is the one on screen (by id or by group). */
  samePerformer: boolean;
  sameStudio: boolean;
  sameTag: boolean;
  /** The address names a different performer than the group on screen. */
  resetPerformerGroup: boolean;
}

export function applyAddress(address: Address): AddressChanges {
  if (address.view === "downloads") {
    // The downloads page writes its ledger's own filters (`q`, `sort`, `dir`,
    // `page`, `per`, `status`, `source`, `downloader`) into the same address.
    // They are not this page's list state, so only the view switch applies;
    // otherwise a downloads search would follow the reader to the scene list.
    return {
      viewChanged: address.view !== pageState.view,
      pageChanged: false,
      sourceChanged: false,
      sortChanged: false,
      searchChanged: false,
      searchByChanged: false,
      criteriaChanged: false,
      performerChanged: false,
      tabChanged: false,
      samePerformer: true,
      sameStudio: true,
      sameTag: true,
      resetPerformerGroup: false,
    };
  }

  const group = pageState.performerGroup as {
    performer?: { stashId?: string };
  } | null;

  const viewChanged = address.view !== pageState.view;
  const pageChanged = address.page !== pageState.page;
  const sourceChanged = address.source !== pageState.sourceEndpoint;
  const sortChanged = !sameSort(
    {
      key: pageState.sortKey,
      dir: pageState.sortDir,
      seed: pageState.sortSeed,
    },
    address.sort
  );
  const searchChanged = address.query !== pageState.search;
  const searchByChanged =
    address.view === "search" && address.searchBy !== pageState.searchBy;
  const criteriaChanged =
    address.criteria.length !== pageState.criteria.length ||
    address.criteria.some(
      (value: string, index: number) => value !== pageState.criteria[index]
    );

  const samePerformer =
    (address.performer.id || null) === (pageState.performerId || null) ||
    !!(
      address.performer.id && group?.performer?.stashId === address.performer.id
    );
  const sameStudio =
    (address.studio.id || null) === (pageState.studioId || null);
  const sameTag = (address.tag.id || null) === (pageState.tagId || null);
  const tabChanged =
    address.performer.tab !== pageState.performerTab ||
    address.studio.tab !== pageState.studioTab ||
    address.tag.tab !== pageState.tagTab;
  // Entering a performer's page from elsewhere: the group painted on screen
  // belongs to another performer, so the header must stop drawing it.
  const resetPerformerGroup =
    address.view === "performerFilter" &&
    !!address.performer.id &&
    group?.performer?.stashId !== address.performer.id;

  pageState.sourceEndpoint = address.source;
  pageState.sortKey = address.sort.key;
  pageState.sortDir = address.sort.dir;
  pageState.sortSeed = address.sort.seed;
  pageState.search = address.query;
  pageState.searchBy = address.searchBy;
  if (searchChanged && address.view === "search" && address.query) {
    // The search mode reads nothing on its own: a term from the address is
    // the one read it must run, and the view watches this counter. A field
    // switch goes through the re-window path instead, so a stored window for
    // that field answers without a source request.
    pageState.searchRun += 1;
  }
  pageState.criteria = address.criteria;
  pageState.page = address.page;

  pageState.performerId = address.performer.id;
  pageState.performerTab = address.performer.tab;
  pageState.performerEndpoint = address.performer.endpoint;
  pageState.studioId = address.studio.id;
  pageState.studioTab = address.studio.tab;
  pageState.studioEndpoint = address.studio.endpoint;
  pageState.tagId = address.tag.id;
  pageState.tagTab = address.tag.tab;
  pageState.tagEndpoint = address.tag.endpoint;

  let performerChanged = false;
  if (address.performers) {
    const next = address.performers;
    performerChanged =
      next.source !== pageState.performerSource ||
      next.sort !== pageState.performerSort ||
      next.dir !== pageState.performerSortDir ||
      next.seed !== pageState.performerSeed;
    pageState.performerSource = next.source;
    pageState.performerSort = next.sort;
    pageState.performerSortDir = next.dir;
    pageState.performerSeed = next.seed;
  }

  return {
    viewChanged,
    pageChanged,
    sourceChanged,
    sortChanged,
    searchChanged,
    searchByChanged,
    criteriaChanged,
    performerChanged,
    tabChanged,
    samePerformer,
    sameStudio,
    sameTag,
    resetPerformerGroup,
  };
}
