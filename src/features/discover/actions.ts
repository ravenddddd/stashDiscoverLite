/**
 * The Discover page's actions: everything a surface may ask the page to do.
 *
 * `page.tsx` keeps the render shell and the address follower; the state moves
 * these functions make live here, so the shell reads as layout and this file
 * as behaviour. They update the page store, name it in the address and ask
 * the datasets to re-read; none of them renders directly.
 */
import { ENTITY_KIND_KEYS } from "@/data/entity-kind";
import { DISCOVER_PATH } from "@/constants";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import { t } from "@/lib/i18n";
import { defaultPerformerCriteria } from "@/features/filter/performers/model";
import {
  criteriaCleared,
  filterFromPage,
  filterToPage,
} from "@/features/filter/host";
import {
  setReleasedValues,
  setSceneStateValues,
} from "@/features/filter/criteria";
import { seedEntityCriteriaValues } from "@/features/entities/criteria";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import {
  releasedOnlyOf,
  sceneFilterValues,
  sceneStateOf,
} from "@/config/list-preferences";
import type { SceneStateFilter } from "@/config/scene-state";
import { DEFAULT_SEARCH_BY, type SearchBy, searchByOf } from "@/config/search";
import {
  defaultSortFor,
  randomSeed,
  sameSort,
  type SortDir,
  type SortKey,
} from "@/config/sort";
import {
  type EntityOpenNavigation,
  pageActions,
} from "@/features/core/context";
import type {
  PerformerSortDir,
  PerformerSortKey,
  PerformerSource,
} from "@/config/performer-list";
import {
  type PageNavigationState,
  type PageQueryState,
  type PageStatePatch,
  pageRefs,
  resetPageDatasets,
  setPageDataset,
  setPageNavigation,
  setPageQuery,
  setPageSlices,
  usePageStore,
} from "@/features/core/state";
import { enabledMode, MODE_VIEWS, modeParam } from "@/features/scenes/modes";
import {
  ENTITY_ROUTES,
  ENTITY_VIEWS,
  pathForView,
  routableView,
  SORT_VIEWS,
  type EntityKind,
} from "./address";
import { pushViewAddress, replaceAddress } from "./address/write";
import {
  ensureData,
  enterDatasets,
  rewindowDataset,
  viewDataKeys,
} from "./page-data";

/**
 * The patch that drops the toolbars' page layers when the list changes.
 *
 * Both filters have two layers (page, default): the toolbar writes
 * the page layer into the address, and the page it was pressed on is the only
 * list it speaks for. Changing view — the Discover tabs or an entity page's
 * tabs — is a different list, so the lower layers answer again. The caller
 * folds this patch into its own single store write.
 *
 * This only moves the state. What has to be re-read is the caller's call:
 * `switchView` forces its view's datasets, while an entity tab switch leaves
 * them alone (its works hook follows the filter values itself). Reloading
 * here would blank the entity page for a re-read it does not need.
 */
function filterResetPatch(
  view: string,
  sourceEndpoint: string | null,
  query: PageQueryState
): PageStatePatch | null {
  const fallback = defaultSortFor(view);
  const sortCarried = !sameSort(
    { key: query.sortKey, dir: query.sortDir },
    fallback
  );
  if (
    sourceEndpoint === null &&
    !sortCarried &&
    !query.search &&
    query.searchBy === DEFAULT_SEARCH_BY &&
    !query.performerSort &&
    query.criteria.length === 0
  ) {
    return null;
  }
  return {
    navigation: { sourceEndpoint: null },
    query: {
      // A criterion belongs to the list it was applied to: leaving the view
      // must not carry it into the next list's address.
      criteria: [],
      sortKey: fallback.key,
      sortDir: fallback.dir,
      sortSeed: 0,
      search: "",
      searchBy: DEFAULT_SEARCH_BY,
      performerSort: "",
      performerSortDir: "asc",
      performerSeed: null,
    },
  };
}

/** Merge two patches, the second overriding the first. */
function mergePatches(
  first: Partial<PageStatePatch> | null,
  second: Partial<PageStatePatch> | null
): Partial<PageStatePatch> {
  if (!first) return second ?? {};
  if (!second) return first;
  return {
    navigation: { ...first.navigation, ...second.navigation },
    query: { ...first.query, ...second.query },
  };
}

/** Drop the current view's datasets so the next read uses the new filter. */
function reloadViewData(): void {
  resetPageDatasets();
  ensureData(viewDataKeys(usePageStore.getState().navigation.view), true);
}

/**
 * Re-read what a page-layer filter changed.
 *
 * The scene-feed views carry the filter in their dataset read, so the cached rows
 * are stale and have to go. An entity page does not: its works reader keys on
 * the filter itself (`useEntityWorks`) and it loads no dataset of its own, so
 * there is nothing here to drop.
 */
export function reloadViewDataForFilter(): void {
  const { navigation, query } = usePageStore.getState();
  // Entity pages sort the rows they hold; the search mode narrows its stored
  // window in the store. A filter or sort on the search re-reads that window;
  // only a submitted term asks the source again.
  if (ENTITY_VIEWS.has(navigation.view)) return;
  if (navigation.view === "search") {
    if (query.search) void rewindowDataset("search");
    return;
  }
  reloadViewData();
}

/**
 * The page-layer filters changed: name them in the address and re-read the
 * list on screen. Every setter ends here, so none drifts on which views carry
 * a filter or what a change makes stale.
 */
function afterFilterChange(
  writeAddress: boolean,
  reload: "filter" | "view" | false = "filter"
): void {
  if (writeAddress)
    replaceAddress(pathForView(usePageStore.getState().navigation.view));
  if (reload === "view") reloadViewData();
  else if (reload === "filter") reloadViewDataForFilter();
}

/**
 * Another source is another list: drop its rows, open at page 1, name it in
 * the address and read it again. The head's pick and the list's own page
 * layer both end here.
 */
export function reloadForSourceChange(): void {
  const { navigation, query } = usePageStore.getState();
  setPageQuery({
    page: 1,
    // A search is a question for one source: ask the new one the same term.
    ...(navigation.view === "search" && query.search
      ? { searchRun: query.searchRun + 1 }
      : {}),
  });
  replaceAddress(pathForView(navigation.view));
  reloadViewData();
}

/**
 * Enter a view: its datasets load or refresh behind their rows under the one
 * rule every entry point shares (`enterDatasets`).
 */
export function ensureViewData(view: string): void {
  enterDatasets(viewDataKeys(view));
}

/**
 * Switches one entity page's tab and names it in the address.
 *
 * Stash's own detail pages do the same (`history.replace`, not push): the
 * back button leaves the page instead of stepping through its tabs.
 */
function switchEntityTab(kind: EntityKind, tab: string): void {
  const route = ENTITY_ROUTES[kind];
  if (!route.tabs.includes(tab)) return;
  const { navigation, query } = usePageStore.getState();
  const previous = navigation[route.tab];
  if (previous === tab) return;
  // The hot tab gives back the sort the page had before it; read it before
  // the tab's own resets below.
  const previousSort =
    kind === "performer"
      ? {
          key: query.sortKey,
          dir: query.sortDir,
          seed: query.sortSeed,
        }
      : null;
  const hotNavigation: Partial<PageNavigationState> = {};
  const hotQuery: Partial<PageQueryState> = {};
  // The hot tab is a ranking: it opens on the ranking's own order and gives
  // the sort the page had before it back when another tab takes over. The
  // field can outlive the tab (a view switch clears it, but a stale one is
  // harmless): the restore only reads it when the hot tab is being left.
  if (kind === "performer" && previousSort) {
    if (tab === "hot") {
      hotNavigation.hotReturnSort = previousSort;
      hotQuery.sortKey = "hot";
      hotQuery.sortDir = "desc";
      hotQuery.sortSeed = 0;
    } else if (previous === "hot") {
      const back = navigation.hotReturnSort;
      hotNavigation.hotReturnSort = null;
      if (back) {
        hotQuery.sortKey = back.key;
        hotQuery.sortDir = back.dir;
        hotQuery.sortSeed = back.seed;
      }
    } else {
      hotNavigation.hotReturnSort = null;
    }
  }
  setPageSlices(
    mergePatches(
      filterResetPatch(navigation.view, navigation.sourceEndpoint, query),
      {
        navigation: { [route.tab]: tab, ...hotNavigation },
        query: { page: 1, ...hotQuery },
      }
    )
  );
  replaceAddress(pathForView(route.view));
}

export function switchPerfTab(tab: string): void {
  switchEntityTab("performer", tab);
}

export function switchStudioTab(tab: string): void {
  switchEntityTab("studio", tab);
}

export function switchTagTab(tab: string): void {
  switchEntityTab("tag", tab);
}

/**
 * An entity page's id resolved to nothing: return to the overview and say so.
 *
 * The address named an entity neither the library nor the source has. There is
 * nothing to open, so the page lands where an address with no id lands — the
 * overview — and the toast names what was missing. The address is replaced,
 * not pushed, so Back does not walk into the empty page again.
 */
export function entityNotFound(kind: EntityKind): void {
  const route = ENTITY_ROUTES[kind];
  const current = usePageStore.getState();
  const navigationPatch = {
    [route.id]: null,
    [route.tab]: null,
    [route.endpoint]: null,
    view: "overview",
    hotReturnSort: null,
    ...(kind === "performer" ? { performerGroup: null } : {}),
  } as Partial<PageNavigationState>;
  const queryPatch: Partial<PageQueryState> = { page: 1 };
  setPageSlices(
    mergePatches(
      { navigation: navigationPatch, query: queryPatch },
      filterResetPatch(
        "overview",
        current.navigation.sourceEndpoint,
        current.query
      )
    )
  );
  replaceAddress(DISCOVER_PATH);
  ensureViewData("overview");
  pageActions().toast(
    t("sdl.entities.error.notFound", { entity: t(ENTITY_KIND_KEYS[kind].one) }),
    {
      variant: "danger",
    }
  );
}

export function switchView(
  view: string,
  extraNavigation: EntityOpenNavigation = {}
): void {
  const current = usePageStore.getState();
  // The scenes tab opens the mode it last showed; its three modes are the
  // views the rest of the page (data, pager, address) already knows.
  if (view === "scenes") view = modeParam(current.navigation.scenesMode);
  let scenesMode = current.navigation.scenesMode;
  if ((MODE_VIEWS as readonly string[]).includes(view)) {
    // A list the reader switched off answers the subscription feed, even when
    // the session remembers it.
    view = enabledMode(view);
    scenesMode = view;
  }
  const changed = current.navigation.view !== view;
  const fallback = changed ? defaultSortFor(view) : null;
  if (changed) {
    // A search's window belongs to the term it was asked for; it is not a
    // list the next mode carries. Opening the search again starts clean.
    if (usePageStore.getState().datasets.search?.data !== undefined) {
      setPageDataset("search", { data: undefined });
    }
  }
  const navigationPatch: Partial<PageNavigationState> = {
    ...extraNavigation,
    view,
    scenesMode,
    ...(changed ? { hotReturnSort: null } : {}),
  };
  const queryPatch: Partial<PageQueryState> = {
    page: 1,
    ...(fallback
      ? {
          // The sort and the search belong to the list they were chosen on:
          // another view opens in its own order, with its own (empty)
          // query. The performers view's sort is a list of its own.
          sortKey: fallback.key,
          sortDir: fallback.dir,
          sortSeed: 0,
          search: "",
          searchBy: DEFAULT_SEARCH_BY,
          performerSort: "",
          performerSortDir: "asc",
        }
      : {}),
  };
  const base = { navigation: navigationPatch, query: queryPatch };
  // The toolbars' filters belong to the list they were pressed in. Carrying
  // one to another view would make the default look hidden, so a view change
  // starts from the lower layer. A view re-selected in place keeps what it has.
  setPageSlices(
    changed
      ? mergePatches(
          base,
          filterResetPatch(view, current.navigation.sourceEndpoint, {
            ...current.query,
            ...queryPatch,
          })
        )
      : base
  );
  // The view's datasets enter under the shared rule: rows stay and refresh
  // behind them when the question is unchanged, and read in front when a
  // carried filter or the reset page made it a different list.
  ensureViewData(view);
  // The view's own address; internal states keep the current one.
  if (routableView(view)) pushViewAddress(pathForView(view));
  try {
    if (pageRefs.content?.closest(".sdl-dp-page")) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  } catch {
    /* the browser declined the scroll; the view still switched */
  }
}

/**
 * Names the source the list views read, in the address (`endpoint=…`).
 *
 * The page layer of the source choice: it belongs to this address, above the
 * browser's pick and the settings' order, and a view switch drops it with the
 * other page layers. `null` returns to the lower layers.
 */
export function setSourceEndpoint(endpoint: string | null): void {
  const next = String(endpoint ?? "").trim() || null;
  if (usePageStore.getState().navigation.sourceEndpoint === next) return;
  setPageNavigation({ sourceEndpoint: next });
  reloadForSourceChange();
}

/**
 * Names the list's page in the address (`?p=3`), so a reload or a link opens
 * the page the reader was on. The window is the read's key, so the caller
 * re-reads it (`rereadWindow` in the view); this only moves the number.
 */
export function setPage(page: number): void {
  const next = Math.max(1, Math.floor(Number(page) || 1));
  if (usePageStore.getState().query.page === next) return;
  setPageQuery({ page: next });
  replaceAddress(pathForView(usePageStore.getState().navigation.view));
}

/**
 * Sets the list's free-text search and re-reads it.
 *
 * The query is the page layer (config/search): it rides in the address and is
 * forgotten with the list. A different query is a different list, so the read
 * restarts at page 1. A source has no search, so a source-backed list answers
 * from the store — `resolveBase` derives the cache, and the toolbar says why.
 */
export function setSearch(query: string): void {
  const next = String(query ?? "").trim();
  const { navigation, query: current } = usePageStore.getState();
  if (current.search === next) return;
  setPageQuery({ search: next, page: 1 });
  afterFilterChange(
    SORT_VIEWS.has(navigation.view) || navigation.view === "performers"
  );
}

/**
 * Runs the search mode's one query.
 *
 * The search is the page's only read that is not a list: it happens when the
 * reader submits a term, answers one page (the source's maximum of 100), and
 * is not repeated for a filter or a sort — those narrow the window already in
 * hand. A different term is a different window, so it starts at page 1; an
 * empty one takes what was on screen away and asks the source nothing.
 */
const MIN_SEARCH_TERM = 2;

/** Drops the previous search answer before a new/empty term is written. */
function dropSearchWindow(): void {
  setPageDataset("search", { data: undefined, error: undefined });
}

export function submitSearch(query: string): void {
  const next = String(query ?? "").trim();
  if (!next) {
    setPageQuery({ search: "", page: 1 });
    dropSearchWindow();
    replaceAddress(pathForView("search"));
    return;
  }
  // A single character is not worth a source request.
  if (next.length < MIN_SEARCH_TERM) return;
  const current = usePageStore.getState().query;
  // The submitted term is the one read that asks the source and replaces the
  // window; every later filter, sort and page reads that window.
  // Asked again on purpose: submitting the same term is a retry, and the
  // view watches this counter rather than the term (which did not change).
  setPageQuery({
    search: next,
    page: 1,
    searchRun: current.searchRun + 1,
  });
  replaceAddress(pathForView("search"));
}

/** Switches the search mode's field and searches the box's current term. */
export function setSearchBy(by: SearchBy, query?: string): void {
  const current = usePageStore.getState().query;
  const nextBy = searchByOf(by);
  const nextTerm = (query ?? current.search).trim();
  if (nextBy === current.searchBy && nextTerm === current.search) return;
  if (nextTerm.length === 1) return;
  setPageQuery({ searchBy: nextBy, search: nextTerm, page: 1 });
  if (!nextTerm) dropSearchWindow();
  replaceAddress(pathForView("search"));
  // A stored window for this field answers without a source request; a
  // missing one makes this read query the source with the new field.
  if (nextTerm) void rewindowDataset("search", false);
}

/**
 * Sets the performers view's list (local, co-starred or trending).
 *
 * A different list opens at page 1 with an empty query, the saved preferences
 * as its filter and the natural order; the criteria, the search and the sort
 * are page layers of the list they were chosen on. The toolbar's quick
 * buttons are views onto the same criteria, so they return to the saved
 * preferences with it.
 */
export function setPerformerMode(mode: PerformerSource): void {
  if (usePageStore.getState().query.performerSource === mode) return;
  const settings = pluginSettingsSnapshot();
  setPageQuery({
    performerSource: mode,
    page: 1,
    search: "",
    criteria: defaultPerformerCriteria(settings, {
      libraryLocked: mode === "local",
      sceneDefaults: sceneFilterValues(settings),
    }),
    performerSort: "",
    performerSortDir: "asc",
    performerSeed: null,
  });
  replaceAddress(pathForView("performers"));
  // The mode is its own list on the store: always a read, search or not.
  reloadViewData();
}

/**
 * Sets the performers sort control's value.
 *
 * The choice is a page layer and rides in the address next to the other
 * filters; the lists keep their natural order until the sort itself lands.
 */
export function setPerformerSort(
  key: PerformerSortKey,
  dir: PerformerSortDir
): void {
  const current = usePageStore.getState().query;
  if (current.performerSort === key && current.performerSortDir === dir) return;
  setPageQuery({
    performerSort: key,
    performerSortDir: dir,
    // Random needs a seed that outlives the page turn; a new choice draws one.
    // The other sorts carry no seed.
    performerSeed:
      key === "random"
        ? (current.performerSeed ?? Math.floor(Math.random() * 1e8))
        : null,
    page: 1,
  });
  replaceAddress(pathForView("performers"));
  // The store orders the list; a new order is a new window, not a repaint.
  reloadViewData();
}

/**
 * Draws a new seed for the performers random sort, keeping the key, the
 * direction and the list.
 */
export function reshufflePerformerSort(): void {
  if (usePageStore.getState().query.performerSort !== "random") return;
  setPageQuery({
    performerSeed: Math.floor(Math.random() * 1e8),
    page: 1,
  });
  replaceAddress(pathForView("performers"));
  reloadViewData();
}

/**
 * Sets the performers view's filter (the encoded criteria and the search)
 * and names it in the address.
 *
 * The criteria are page layers with no session layer; the store applies them
 * before it counts and pages, so the list is re-read.
 */
export function setPerformerFilter(
  patch: Partial<{ criteria: string[]; search: string }>
): void {
  const current = usePageStore.getState();
  const criteria =
    patch.criteria === undefined ? current.query.criteria : patch.criteria;
  // A list the reader clears keeps the bare `c=` marker, the way the scenes
  // lists do: a reload then opens it cleared instead of seeding the settings
  // back. The marker is only written when the patch itself empties the list.
  const nextCriteria =
    patch.criteria !== undefined && !criteria.length ? [""] : criteria;
  const search =
    patch.search === undefined ? current.query.search : patch.search;
  const sameCriteria =
    nextCriteria.length === current.query.criteria.length &&
    nextCriteria.every(
      (value, index) => value === current.query.criteria[index]
    );
  if (sameCriteria && search === current.query.search) {
    return;
  }
  setPageQuery({ criteria: nextCriteria, search, page: 1 });
  // Every criterion narrows the list in the store, so its window and total
  // are stale.
  afterFilterChange(current.navigation.view === "performers", "view");
}

/**
 * Sets the list's sort and re-reads it.
 *
 * The choice is the page layer (config/sort): it rides in the address and is
 * forgotten with the list. A different order is a different list, so the read
 * restarts at page 1. A key the source cannot serve makes the list read the
 * cache (`resolveBase`), and the toolbar draws the cache switch locked.
 */
export function setSort(key: SortKey, dir: SortDir): void {
  const current = usePageStore.getState();
  const sameChoice =
    current.query.sortKey === key && current.query.sortDir === dir;
  // Picking random again draws a new seed — that is the reshuffle. Any other
  // key carries no seed.
  if (sameChoice && key !== "random") return;
  setPageQuery({
    sortKey: key,
    sortDir: dir,
    sortSeed: key === "random" ? randomSeed() : 0,
    page: 1,
  });
  // Entity pages sort the rows they hold; blanking their datasets would blank
  // the header for no reason (the same rule the other page filters follow).
  afterFilterChange(SORT_VIEWS.has(current.navigation.view));
}

/**
 * The filter dialog applied: the criteria join the page layer the sort and the
 * search already use — page 1, the address, and a re-read. A criterion makes
 * the read cache-only (the backend enforces the same rule), because the source
 * cannot answer one and a source page filtered afterwards is a slice of the
 * wrong page.
 */
export function applySceneFilter(next: ListFilterModel): void {
  const page = filterToPage(next);
  const view = usePageStore.getState().navigation.view;
  // A list the reader clears stays cleared: the bare `c=` marker says so in
  // the address (through a reload), so the read answers without a window, a
  // state or a cache scope instead of seeding the settings back — removing
  // the last chip used to bring it right back. A fresh list has no `c=`
  // at all and still opens from the settings.
  setPageQuery({
    criteria: page.criteria.length ? page.criteria : [""],
    search: page.search,
    page: 1,
  });
  afterFilterChange(routableView(view));
}

/**
 * Writes the released window as a criterion and re-reads the list.
 *
 * `null` means "the setting's answer": the criterion is written with its
 * value, so the list on screen and the address agree (an absent criterion
 * means both ends, not "ask the setting again").
 */
export function setIncludeUpcoming(includeUpcoming: boolean | null): void {
  const current = usePageStore.getState();
  const settings = pluginSettingsSnapshot();
  const picked =
    includeUpcoming ?? !releasedOnlyOf(sceneFilterValues(settings).released);
  let model = filterFromPage(
    { criteria: current.query.criteria },
    FilmListFilterOptions
  );
  model = setReleasedValues(model, picked ? [] : ["released"]);
  setPageQuery({ criteria: model.criteriaQueryParams(), page: 1 });
  // A different window is a different list: page 1 of it, not page 4.
  afterFilterChange(routableView(current.navigation.view));
}

/**
 * The tri-state scene filter, written as the same criterion the dialog uses.
 *
 * `null` writes the setting's value (see `setIncludeUpcoming`); the toolbar
 * and the dialog edit one entry, so they cannot describe different lists.
 */
export function setSceneState(sceneState: SceneStateFilter | null): void {
  const current = usePageStore.getState();
  const settings = pluginSettingsSnapshot();
  const picked =
    sceneState ??
    sceneStateOf(sceneFilterValues(settings).scene_state) ??
    "normal";
  let model = filterFromPage(
    { criteria: current.query.criteria },
    FilmListFilterOptions
  );
  model = setSceneStateValues(model, [picked]);
  setPageQuery({ criteria: model.criteriaQueryParams(), page: 1 });
  afterFilterChange(routableView(current.navigation.view));
}

/**
 * Seed an entity page's window and scene state into its criteria.
 *
 * The page reads one entity's works; like every other list, its window and
 * state are criteria. An open on an address that names none seeds them from
 * the setting (or this visit's page-layer value, when it has one) and writes
 * the address, so a reload or a shared link carries the filter.
 * Only the missing two are filled: a link that names one keeps it.
 *
 * Called once per mount, after the settings have landed (the view's filter
 * hook); the entity pages' rows re-read through their own hook, so this only
 * moves the state and the address.
 */
export function seedEntityCriteria(): void {
  const current = usePageStore.getState();
  if (!ENTITY_VIEWS.has(current.navigation.view)) return;
  // A list the reader cleared keeps its empty criteria: seeding here would
  // put the saved window, state and cache scope back on an address that was
  // deliberately emptied.
  if (criteriaCleared(current.query.criteria)) return;
  const settings = pluginSettingsSnapshot();
  if (!settings) return;
  const next = seedEntityCriteriaValues(
    current.query.criteria,
    sceneFilterValues(settings)
  );
  if (
    next.length === current.query.criteria.length &&
    next.every((value, index) => value === current.query.criteria[index])
  ) {
    return;
  }
  setPageQuery({ criteria: next });
  afterFilterChange(true, false);
}

/**
 * Opens one entity on another source's page: the path carries the id that
 * source knows it by, the query names the source.
 */
export function openEntitySource(
  kind: EntityKind,
  boxId: string,
  endpoint: string
): void {
  // The same entity on another source is the same page. Carry what is painted
  // over with the new id: the local record (and its other source links) stays
  // the same, so the header and the source switch keep their links while the
  // new source's profile and list load behind them. The old source's rows are
  // dropped — they are not this source's list.
  const route = ENTITY_ROUTES[kind];
  const { navigation } = usePageStore.getState();
  let performerGroup = navigation.performerGroup;
  if (kind === "performer") {
    const group = performerGroup as {
      performer?: Record<string, unknown>;
      items?: unknown[];
    } | null;
    if (group?.performer) {
      performerGroup = {
        ...group,
        performer: { ...group.performer, stashId: boxId },
        items: [],
      };
    }
  }
  setPageNavigation({
    [route.id]: boxId,
    [route.endpoint]: endpoint,
    ...(kind === "performer" ? { performerGroup } : {}),
  } as Partial<typeof navigation>);
  // The address is the page's own: the tab, the criteria, the search, the
  // sort and the page ride with it, so switching the source keeps everything
  // the reader had chosen (a hand-built path dropped all of them and the
  // address sync then reset the list).
  pushViewAddress(pathForView(route.view));
}
