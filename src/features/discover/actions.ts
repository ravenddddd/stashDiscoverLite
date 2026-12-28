/**
 * The Discover page's actions: everything a surface may ask the page to do.
 *
 * `page.tsx` keeps the render shell and the address follower; the state moves
 * these functions make live here, so the shell reads as layout and this file
 * as behaviour. They write `pageState`, name it in the address and ask the
 * datasets to re-read; none of them renders.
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
import { pageActions } from "@/features/core/context";
import type {
  PerformerSortDir,
  PerformerSortKey,
  PerformerSource,
} from "@/config/performer-list";
import { notifyPage, pageState } from "@/features/core/state";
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
 * Drops the toolbars' page layers when the list on screen changes.
 *
 * Both filters have two layers (page, default): the toolbar writes
 * the page layer into the address, and the page it was pressed on is the only
 * list it speaks for. Changing view — the Discover tabs or an entity page's
 * tabs — is a different list, so the lower layers answer again.
 *
 * This only moves the state. What has to be re-read is the caller's call:
 * `switchView` forces its view's datasets, while an entity tab switch leaves
 * them alone (its works hook follows the filter values itself). Reloading
 * here would blank the entity page for a re-read it does not need.
 */
function dropPageFilters(): boolean {
  const fallback = defaultSortFor(pageState.view);
  const sortCarried = !sameSort(
    { key: pageState.sortKey, dir: pageState.sortDir },
    fallback
  );
  if (
    pageState.sourceEndpoint === null &&
    !sortCarried &&
    !pageState.search &&
    pageState.searchBy === DEFAULT_SEARCH_BY &&
    !pageState.performerSort &&
    pageState.criteria.length === 0
  ) {
    return false;
  }
  pageState.sourceEndpoint = null;
  // A criterion belongs to the list it was applied to: leaving the view must
  // not carry it into the next list's address.
  pageState.criteria = [];
  pageState.sortKey = fallback.key;
  pageState.sortDir = fallback.dir;
  pageState.sortSeed = 0;
  pageState.search = "";
  pageState.searchBy = DEFAULT_SEARCH_BY;
  pageState.performerSort = "";
  pageState.performerSortDir = "asc";
  pageState.performerSeed = null;
  return true;
}

/** Drop the current view's datasets so the next read uses the new filter. */
function reloadViewData(): void {
  pageState.d = {};
  pageState.err = {};
  pageState.loading = {};
  ensureData(viewDataKeys(pageState.view), true);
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
  // Entity pages sort the rows they hold; the search mode narrows its stored
  // window in the store. A filter or sort on the search re-reads that window;
  // only a submitted term asks the source again.
  if (ENTITY_VIEWS.has(pageState.view)) return;
  if (pageState.view === "search") {
    if (pageState.search) void rewindowDataset("search");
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
  if (writeAddress) replaceAddress(pathForView(pageState.view));
  if (reload === "view") reloadViewData();
  else if (reload === "filter") reloadViewDataForFilter();
  notifyPage();
}

/**
 * Another source is another list: drop its rows, open at page 1, name it in
 * the address and read it again. The head's pick and the list's own page
 * layer both end here.
 */
export function reloadForSourceChange(): void {
  pageState.page = 1;
  replaceAddress(pathForView(pageState.view));
  reloadViewData();
  // A search is a question for one source: ask the new one the same term.
  if (pageState.view === "search" && pageState.search) pageState.searchRun += 1;
  notifyPage();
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
  const previous = pageState[route.tab];
  if (previous === tab) return;
  // The hot tab gives back the sort the page had before it; read it before
  // the tab's own resets below.
  const previousSort =
    kind === "performer"
      ? {
          key: pageState.sortKey,
          dir: pageState.sortDir,
          seed: pageState.sortSeed,
        }
      : null;
  pageState[route.tab] = tab;
  // Another tab is another list: its pages and filters are not this one's.
  pageState.page = 1;
  dropPageFilters();
  // The hot tab is a ranking: it opens on the ranking's own order and gives
  // the sort the page had before it back when another tab takes over. The
  // field can outlive the tab (a view switch clears it, but a stale one is
  // harmless): the restore only reads it when the hot tab is being left.
  if (kind === "performer" && previousSort) {
    if (tab === "hot") {
      pageState.hotReturnSort = previousSort;
      pageState.sortKey = "hot";
      pageState.sortDir = "desc";
      pageState.sortSeed = 0;
    } else if (previous === "hot") {
      const back = pageState.hotReturnSort;
      pageState.hotReturnSort = null;
      if (back) {
        pageState.sortKey = back.key;
        pageState.sortDir = back.dir;
        pageState.sortSeed = back.seed;
      }
    } else {
      pageState.hotReturnSort = null;
    }
  }
  replaceAddress(pathForView(route.view));
  notifyPage();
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
  pageState[route.id] = null;
  pageState[route.tab] = null;
  pageState[route.endpoint] = null;
  if (kind === "performer") pageState.performerGroup = null;
  pageState.view = "overview";
  pageState.page = 1;
  pageState.hotReturnSort = null;
  dropPageFilters();
  replaceAddress(DISCOVER_PATH);
  ensureViewData("overview");
  notifyPage();
  pageActions().toast(
    t("sdl.entities.error.notFound", { entity: t(ENTITY_KIND_KEYS[kind].one) }),
    {
      variant: "danger",
    }
  );
}

export function switchView(view: string): void {
  // The scenes tab opens the mode it last showed; its three modes are the
  // views the rest of the page (data, pager, address) already knows.
  if (view === "scenes") view = modeParam(pageState.scenesMode);
  if ((MODE_VIEWS as readonly string[]).includes(view)) {
    // A list the reader switched off answers the subscription feed, even when
    // the session remembers it.
    view = enabledMode(view);
    pageState.scenesMode = view;
  }
  const changed = pageState.view !== view;
  pageState.view = view;
  pageState.page = 1;
  if (changed) {
    // A search's window belongs to the term it was asked for; it is not a
    // list the next mode carries. Opening the search again starts clean.
    delete (pageState.d as Record<string, unknown>).search;
    // The sort and the search belong to the list they were chosen on: another
    // view opens in its own order, with its own (empty) query. The performers
    // view's sort is a list of its own.
    const fallback = defaultSortFor(view);
    pageState.sortKey = fallback.key;
    pageState.sortDir = fallback.dir;
    pageState.sortSeed = 0;
    pageState.search = "";
    pageState.searchBy = DEFAULT_SEARCH_BY;
    pageState.performerSort = "";
    pageState.hotReturnSort = null;
    pageState.performerSortDir = "asc";
  }
  // The toolbars' filters belong to the list they were pressed in. Carrying
  // one to another view would make the default look ignored, so a view change
  // starts from the lower layer. A view
  // re-selected in place keeps what it has.
  if (changed) dropPageFilters();
  // The view's datasets enter under the shared rule: rows stay and refresh
  // behind them when the question is unchanged, and read in front when a
  // carried filter or the reset page made it a different list.
  ensureViewData(view);
  notifyPage();
  // The view's own address; internal states keep the current one.
  if (routableView(view)) pushViewAddress(pathForView(view));
  try {
    if (pageState.refs.content?.closest(".sdl-dp-page")) {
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
  if (pageState.sourceEndpoint === next) return;
  pageState.sourceEndpoint = next;
  reloadForSourceChange();
}

/**
 * Names the list's page in the address (`?p=3`), so a reload or a link opens
 * the page the reader was on. The window is the read's key, so the caller
 * re-reads it (`rereadWindow` in the view); this only moves the number.
 */
export function setPage(page: number): void {
  const next = Math.max(1, Math.floor(Number(page) || 1));
  if (pageState.page === next) return;
  pageState.page = next;
  replaceAddress(pathForView(pageState.view));
  notifyPage();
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
  if (pageState.search === next) return;
  pageState.search = next;
  pageState.page = 1;
  afterFilterChange(
    SORT_VIEWS.has(pageState.view) || pageState.view === "performers"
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
  delete (pageState.d as Record<string, unknown>).search;
  delete (pageState.err as Record<string, unknown>).search;
}

export function submitSearch(query: string): void {
  const next = String(query ?? "").trim();
  if (!next) {
    pageState.search = "";
    pageState.page = 1;
    dropSearchWindow();
    replaceAddress(pathForView("search"));
    notifyPage();
    return;
  }
  // A single character is not worth a source request.
  if (next.length < MIN_SEARCH_TERM) return;
  pageState.search = next;
  pageState.page = 1;
  // The submitted term is the one read that asks the source and replaces the
  // window; every later filter, sort and page reads that window.
  // Asked again on purpose: submitting the same term is a retry, and the
  // view watches this counter rather than the term (which did not change).
  pageState.searchRun += 1;
  replaceAddress(pathForView("search"));
  notifyPage();
}

/** Switches the search mode's field and searches the box's current term. */
export function setSearchBy(by: SearchBy, query?: string): void {
  const nextBy = searchByOf(by);
  const nextTerm = (query ?? pageState.search).trim();
  if (nextBy === pageState.searchBy && nextTerm === pageState.search) return;
  if (nextTerm.length === 1) return;
  pageState.searchBy = nextBy;
  pageState.search = nextTerm;
  pageState.page = 1;
  if (!nextTerm) dropSearchWindow();
  replaceAddress(pathForView("search"));
  // A stored window for this field answers without a source request; a
  // missing one makes this read query the source with the new field.
  if (nextTerm) void rewindowDataset("search", false);
  notifyPage();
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
  if (pageState.performerSource === mode) return;
  pageState.performerSource = mode;
  pageState.page = 1;
  pageState.search = "";
  const settings = pluginSettingsSnapshot();
  pageState.criteria = defaultPerformerCriteria(settings, {
    libraryLocked: mode === "local",
    sceneDefaults: sceneFilterValues(settings),
  });
  pageState.performerSort = "";
  pageState.performerSortDir = "asc";
  pageState.performerSeed = null;
  replaceAddress(pathForView("performers"));
  // The mode is its own list on the store: always a read, search or not.
  reloadViewData();
  notifyPage();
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
  if (pageState.performerSort === key && pageState.performerSortDir === dir)
    return;
  pageState.performerSort = key;
  pageState.performerSortDir = dir;
  // Random needs a seed that outlives the page turn; a new choice draws one.
  // The other sorts carry no seed.
  if (key === "random") {
    pageState.performerSeed =
      pageState.performerSeed ?? Math.floor(Math.random() * 1e8);
  } else {
    pageState.performerSeed = null;
  }
  pageState.page = 1;
  replaceAddress(pathForView("performers"));
  // The store orders the list; a new order is a new window, not a repaint.
  reloadViewData();
  notifyPage();
}

/**
 * Draws a new seed for the performers random sort, keeping the key, the
 * direction and the list.
 */
export function reshufflePerformerSort(): void {
  if (pageState.performerSort !== "random") return;
  pageState.performerSeed = Math.floor(Math.random() * 1e8);
  pageState.page = 1;
  replaceAddress(pathForView("performers"));
  reloadViewData();
  notifyPage();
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
  const criteria =
    patch.criteria === undefined ? pageState.criteria : patch.criteria;
  // A list the reader clears keeps the bare `c=` marker, the way the scenes
  // lists do: a reload then opens it cleared instead of seeding the settings
  // back. The marker is only written when the patch itself empties the list.
  const nextCriteria =
    patch.criteria !== undefined && !criteria.length ? [""] : criteria;
  const search = patch.search === undefined ? pageState.search : patch.search;
  const sameCriteria =
    nextCriteria.length === pageState.criteria.length &&
    nextCriteria.every((value, index) => value === pageState.criteria[index]);
  if (sameCriteria && search === pageState.search) {
    return;
  }
  pageState.criteria = nextCriteria;
  pageState.search = search;
  pageState.page = 1;
  // Every criterion narrows the list in the store, so its window and total
  // are stale.
  afterFilterChange(pageState.view === "performers", "view");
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
  const sameChoice = pageState.sortKey === key && pageState.sortDir === dir;
  // Picking random again draws a new seed — that is the reshuffle. Any other
  // key carries no seed.
  if (sameChoice && key !== "random") return;
  pageState.sortKey = key;
  pageState.sortDir = dir;
  pageState.sortSeed = key === "random" ? randomSeed() : 0;
  pageState.page = 1;
  // Entity pages sort the rows they hold; blanking their datasets would blank
  // the header for no reason (the same rule the other page filters follow).
  afterFilterChange(SORT_VIEWS.has(pageState.view));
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
  // A list the reader clears stays cleared: the bare `c=` marker says so in
  // the address (through a reload), so the read answers without a window, a
  // state or a cache scope instead of seeding the settings back — removing
  // the last chip used to bring it right back. A fresh list has no `c=`
  // at all and still opens from the settings.
  pageState.criteria = page.criteria.length ? page.criteria : [""];
  pageState.search = page.search;
  pageState.page = 1;
  afterFilterChange(routableView(pageState.view));
}

/**
 * Writes the released window as a criterion and re-reads the list.
 *
 * `null` means "the setting's answer": the criterion is written with its
 * value, so the list on screen and the address agree (an absent criterion
 * means both ends, not "ask the setting again").
 */
export function setIncludeUpcoming(includeUpcoming: boolean | null): void {
  const settings = pluginSettingsSnapshot();
  const picked =
    includeUpcoming ?? !releasedOnlyOf(sceneFilterValues(settings).released);
  let model = filterFromPage(
    { criteria: pageState.criteria },
    FilmListFilterOptions
  );
  model = setReleasedValues(model, picked ? [] : ["released"]);
  pageState.criteria = model.criteriaQueryParams();
  // A different window is a different list: page 1 of it, not page 4.
  pageState.page = 1;
  afterFilterChange(routableView(pageState.view));
}

/**
 * The tri-state scene filter, written as the same criterion the dialog uses.
 *
 * `null` writes the setting's value (see `setIncludeUpcoming`); the toolbar
 * and the dialog edit one entry, so they cannot describe different lists.
 */
export function setSceneState(sceneState: SceneStateFilter | null): void {
  const settings = pluginSettingsSnapshot();
  const picked =
    sceneState ??
    sceneStateOf(sceneFilterValues(settings).scene_state) ??
    "normal";
  let model = filterFromPage(
    { criteria: pageState.criteria },
    FilmListFilterOptions
  );
  model = setSceneStateValues(model, [picked]);
  pageState.criteria = model.criteriaQueryParams();
  pageState.page = 1;
  afterFilterChange(routableView(pageState.view));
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
  if (!ENTITY_VIEWS.has(pageState.view)) return;
  // A list the reader cleared keeps its empty criteria: seeding here would
  // put the saved window, state and cache scope back on an address that was
  // deliberately emptied.
  if (criteriaCleared(pageState.criteria)) return;
  const settings = pluginSettingsSnapshot();
  if (!settings) return;
  const next = seedEntityCriteriaValues(
    pageState.criteria,
    sceneFilterValues(settings)
  );
  if (
    next.length === pageState.criteria.length &&
    next.every((value, index) => value === pageState.criteria[index])
  ) {
    return;
  }
  pageState.criteria = next;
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
  pageState[route.id] = boxId;
  pageState[route.endpoint] = endpoint;
  if (kind === "performer") {
    const group = pageState.performerGroup as {
      performer?: Record<string, unknown>;
      items?: unknown[];
    } | null;
    if (group?.performer) {
      pageState.performerGroup = {
        ...group,
        performer: { ...group.performer, stashId: boxId },
        items: [],
      };
    }
  }
  // The address is the page's own: the tab, the criteria, the search, the
  // sort and the page ride with it, so switching the source keeps everything
  // the reader had chosen (a hand-built path dropped all of them and the
  // address sync then reset the list).
  pushViewAddress(pathForView(route.view));
  notifyPage();
}
