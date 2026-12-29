/**
 * Writes one parsed address into the page store, and says what changed.
 *
 * The caller owns the consequences: which lists have to be read again, and
 * whether the view itself switched. Keeping the flags here is what lets the
 * router's effect and the polling fallback share one implementation — they
 * used to drift because each compared the old state by hand.
 */
import { sameSort } from "@/config/sort";
import {
  type PageNavigationState,
  type PageQueryState,
  usePageStore,
  setPageSlices,
} from "@/features/core/state";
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
  /** The address's performer is the one on screen (by id or by group). */
  samePerformer: boolean;
  sameStudio: boolean;
  sameTag: boolean;
  /** The address names a different performer than the group on screen. */
  resetPerformerGroup: boolean;
}

export function applyAddress(address: Address): AddressChanges {
  const { navigation, query } = usePageStore.getState();
  if (address.view === "downloads") {
    // The downloads page writes its ledger's own filters (`q`, `sort`, `dir`,
    // `page`, `per`, `status`, `source`, `downloader`) into the same address.
    // They are not this page's list state, so only the view switch applies;
    // otherwise a downloads search would follow the reader to the scene list.
    const viewChanged = address.view !== navigation.view;
    if (viewChanged) setPageSlices({ navigation: { view: address.view } });
    return {
      viewChanged,
      pageChanged: false,
      sourceChanged: false,
      sortChanged: false,
      searchChanged: false,
      searchByChanged: false,
      criteriaChanged: false,
      performerChanged: false,
      samePerformer: true,
      sameStudio: true,
      sameTag: true,
      resetPerformerGroup: false,
    };
  }

  const group = navigation.performerGroup as {
    performer?: { stashId?: string };
  } | null;

  const viewChanged = address.view !== navigation.view;
  const pageChanged = address.page !== query.page;
  const sourceChanged = address.source !== navigation.sourceEndpoint;
  const sortChanged = !sameSort(
    {
      key: query.sortKey,
      dir: query.sortDir,
      seed: query.sortSeed,
    },
    address.sort
  );
  const searchChanged = address.query !== query.search;
  const searchByChanged =
    address.view === "search" && address.searchBy !== query.searchBy;
  const criteriaChanged =
    address.criteria.length !== query.criteria.length ||
    address.criteria.some(
      (value: string, index: number) => value !== query.criteria[index]
    );

  const samePerformer =
    (address.performer.id || null) === (navigation.performerId || null) ||
    !!(
      address.performer.id && group?.performer?.stashId === address.performer.id
    );
  const sameStudio =
    (address.studio.id || null) === (navigation.studioId || null);
  const sameTag = (address.tag.id || null) === (navigation.tagId || null);
  // Entering a performer's page from elsewhere: the group painted on screen
  // belongs to another performer, so the header must stop drawing it.
  const resetPerformerGroup =
    address.view === "performerFilter" &&
    !!address.performer.id &&
    group?.performer?.stashId !== address.performer.id;

  let performerChanged = false;
  if (address.performers) {
    const next = address.performers;
    performerChanged =
      next.source !== query.performerSource ||
      next.sort !== query.performerSort ||
      next.dir !== query.performerSortDir ||
      next.seed !== query.performerSeed;
  }

  const searchRun =
    searchChanged && address.view === "search" && address.query
      ? query.searchRun + 1
      : query.searchRun;
  const navigationPatch: Partial<PageNavigationState> = {
    view: address.view,
    ...(address.mode ? { scenesMode: address.mode } : {}),
    ...(resetPerformerGroup || address.emptyEntity
      ? { performerGroup: null }
      : {}),
    sourceEndpoint: address.source,
    performerId: address.performer.id,
    performerTab: address.performer.tab,
    performerEndpoint: address.performer.endpoint,
    studioId: address.studio.id,
    studioTab: address.studio.tab,
    studioEndpoint: address.studio.endpoint,
    tagId: address.tag.id,
    tagTab: address.tag.tab,
    tagEndpoint: address.tag.endpoint,
  };
  const queryPatch: Partial<PageQueryState> = {
    sortKey: address.sort.key,
    sortDir: address.sort.dir,
    sortSeed: address.sort.seed,
    search: address.query,
    searchBy: address.searchBy,
    searchRun,
    ...(criteriaChanged ? { criteria: address.criteria } : {}),
    page: address.page,
    ...(address.performers
      ? {
          performerSource: address.performers.source,
          performerSort: address.performers.sort,
          performerSortDir: address.performers.dir,
          performerSeed: address.performers.seed,
        }
      : {}),
  };
  const navigationChanged = Object.keys(navigationPatch).some(
    (key) =>
      navigation[key as keyof typeof navigation] !==
      navigationPatch[key as keyof typeof navigation]
  );
  const queryChanged = Object.keys(queryPatch).some(
    (key) =>
      query[key as keyof typeof query] !== queryPatch[key as keyof typeof query]
  );
  if (navigationChanged || queryChanged) {
    setPageSlices({ navigation: navigationPatch, query: queryPatch });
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
    samePerformer,
    sameStudio,
    sameTag,
    resetPerformerGroup,
  };
}
