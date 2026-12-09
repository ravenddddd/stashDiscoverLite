/**
 * Writes one parsed address into `pageState`, and says what changed.
 *
 * The caller owns the consequences: which lists have to be read again, and
 * whether the view itself switched. Keeping the flags here is what lets the
 * router's effect and the polling fallback share one implementation — they
 * used to drift because each compared the old state by hand.
 */
import { sameSort } from "@/config/sort";
import { pageState as _dp } from "@/features/core/state";
import type { Address } from "./read";

export interface AddressChanges {
  /** The address names another view; the caller switches and reads it. */
  viewChanged: boolean;
  pageChanged: boolean;
  sourceChanged: boolean;
  sortChanged: boolean;
  searchChanged: boolean;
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
      viewChanged: address.view !== _dp.view,
      pageChanged: false,
      sourceChanged: false,
      sortChanged: false,
      searchChanged: false,
      criteriaChanged: false,
      performerChanged: false,
      tabChanged: false,
      samePerformer: true,
      sameStudio: true,
      sameTag: true,
      resetPerformerGroup: false,
    };
  }

  const group = _dp.performerGroup as {
    performer?: { stashId?: string };
  } | null;

  const viewChanged = address.view !== _dp.view;
  const pageChanged = address.page !== _dp.page;
  const sourceChanged = address.source !== _dp.sourceEndpoint;
  const sortChanged = !sameSort(
    { key: _dp.sortKey, dir: _dp.sortDir, seed: _dp.sortSeed },
    address.sort
  );
  const searchChanged = address.query !== _dp.search;
  const criteriaChanged =
    address.criteria.length !== _dp.criteria.length ||
    address.criteria.some(
      (value: string, index: number) => value !== _dp.criteria[index]
    );

  const samePerformer =
    (address.performer.id || null) === (_dp.performerId || null) ||
    !!(
      address.performer.id && group?.performer?.stashId === address.performer.id
    );
  const sameStudio = (address.studio.id || null) === (_dp.studioId || null);
  const sameTag = (address.tag.id || null) === (_dp.tagId || null);
  const tabChanged =
    address.performer.tab !== _dp.performerTab ||
    address.studio.tab !== _dp.studioTab ||
    address.tag.tab !== _dp.tagTab;
  // Entering a performer's page from elsewhere: the group painted on screen
  // belongs to another performer, so the header must stop drawing it.
  const resetPerformerGroup =
    address.view === "performerFilter" &&
    !!address.performer.id &&
    group?.performer?.stashId !== address.performer.id;

  _dp.sourceEndpoint = address.source;
  _dp.sortKey = address.sort.key;
  _dp.sortDir = address.sort.dir;
  _dp.sortSeed = address.sort.seed;
  _dp.search = address.query;
  if (searchChanged && address.view === "search" && address.query) {
    // The search mode reads nothing on its own: a term from the address is
    // the one read it must run, and the view watches this counter.
    _dp.searchRun += 1;
  }
  _dp.criteria = address.criteria;
  _dp.page = address.page;

  _dp.performerId = address.performer.id;
  _dp.performerTab = address.performer.tab;
  _dp.performerEndpoint = address.performer.endpoint;
  _dp.studioId = address.studio.id;
  _dp.studioTab = address.studio.tab;
  _dp.studioEndpoint = address.studio.endpoint;
  _dp.tagId = address.tag.id;
  _dp.tagTab = address.tag.tab;
  _dp.tagEndpoint = address.tag.endpoint;

  let performerChanged = false;
  if (address.performers) {
    const next = address.performers;
    performerChanged =
      next.source !== _dp.performerSource ||
      next.sort !== _dp.performerSort ||
      next.dir !== _dp.performerSortDir ||
      next.seed !== _dp.performerSeed;
    _dp.performerSource = next.source;
    _dp.performerSort = next.sort;
    _dp.performerSortDir = next.dir;
    _dp.performerSeed = next.seed;
  }

  return {
    viewChanged,
    pageChanged,
    sourceChanged,
    sortChanged,
    searchChanged,
    criteriaChanged,
    performerChanged,
    tabChanged,
    samePerformer,
    sameStudio,
    sameTag,
    resetPerformerGroup,
  };
}
