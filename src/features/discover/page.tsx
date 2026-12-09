/**
 * The Discover page's React shell.
 *
 * The page root, the header and the tabs are React; the content area is still
 * handed to the view renderers one at a time, so this file is the seam the
 * migration moves through. `pageState` is an external store: `usePageVersion`
 * subscribes, and anything that changes what the page shows ends with
 * `notifyPage()`.
 *
 * The old shell built the chrome once and then patched it node by node
 * (`syncChrome`); here the header derives everything from `pageState`, so a
 * refresh state or a fetched dataset is one render pass.
 */
import { t } from "@/lib/i18n";
import { Button, faCog, faSatelliteDish, Icon } from "@/native/stash";
import { React } from "@/ui/react";
import { appUrl } from "@/lib/url";
import {
  criteriaCleared,
  filterFromPage,
  filterToPage,
} from "@/features/filter/host";
import type { ListFilterModel } from "@/native/filter/filter";

import { syncStickyEnv } from "@/features/discover/sticky";
import { syncIfDue } from "./data/live";
import { seedEntityCriteriaValues } from "@/features/entities/criteria";
import { defaultPerformerCriteria } from "@/features/filter/performers/model";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import {
  effectiveIncludeUpcoming,
  effectiveSceneState,
  effectiveShowOwned,
} from "@/config/list-preferences";
import type { SceneStateFilter } from "@/config/scene-state";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import {
  setReleasedValues,
  setSceneStateValues,
} from "@/features/filter/criteria";
import {
  ensureData,
  loadDataset,
  refreshDatasets,
  viewDataKeys,
} from "./page-data";
import {
  notifyPage,
  pageState as _dp,
  pageVersion,
  subscribePage,
} from "./state";
import { SourcePicker } from "./ui/source-picker";
import { errText } from "@/lib/errors";
import { StatePanel } from "@/ui/scene-list/state";
import { Tabs } from "./ui/tabs";
import type {
  PerformerSortDir,
  PerformerSortKey,
  PerformerSource,
} from "@/features/discover/address/performer-route";
import {
  defaultSortFor,
  randomSeed,
  sameSort,
  type SortDir,
  type SortKey,
} from "@/config/sort";
import { MODE_VIEWS, VIEWS } from "./views/nav";
import {
  applyAddress,
  ENTITY_ROUTES,
  ENTITY_VIEWS,
  PAGED_VIEWS,
  parseAddress,
  pathForView,
  routableView,
  SORT_VIEWS,
  viewHref,
  type EntityKind,
} from "./address";
import { SceneFeedView } from "@/features/scenes/view";
import { OverviewView } from "@/features/overview/view";
import { PerformerFilterView } from "@/features/entities/performer";
import { StudioFilterView } from "@/features/entities/studio";
import { TagFilterView } from "@/features/entities/tag";
import { PerformersView } from "@/features/performers/view";
import { DownloadsView } from "@/features/downloads/page";
import { SettingsView } from "@/features/settings/page";

/** Re-renders the shell whenever `pageState` changes. */
function usePageVersion(): number {
  return React.useSyncExternalStore(subscribePage, pageVersion, pageVersion);
}

/**
 * Whether the reader is on a phone-width screen (≤480px), where the whole
 * title block is the refresh control.
 */

function PageHead(): unknown {
  // The source pick re-reads the page: drop what the old source answered and
  // start the datasets again.
  const reloadForSource = () => {
    _dp.d = {};
    _dp.err = {};
    // Another source is another list, and its page 1 has nothing in common
    // with the page this one was on. The address is the page layer too: it
    // must not keep naming the page this list no longer is.
    _dp.page = 1;
    replaceAddress(pathForView(_dp.view));
    ensureData(viewDataKeys(_dp.view), true);
    // A search is a question for one source: ask the new one the same term
    // instead of leaving the mode without rows.
    if (_dp.view === "search" && _dp.search) _dp.searchRun += 1;
    notifyPage();
  };

  // The head's picker is the session's; an address that names a source is a
  // page layer above it, so a pick here has to drop the address's value
  // first or it would be shadowed by it.
  const pickSource = () => {
    if (_dp.sourceEndpoint !== null) setSourceEndpoint(null);
    else reloadForSource();
  };

  return (
    <div className="sdl-dp-head">
      <h2 className="sdl-dp-title">
        <Icon icon={faSatelliteDish} />
        <span>{t("dp.shell.title")}</span>
      </h2>
      <PageTabs />
      <span className="sdl-dp-head-tools">
        {/* The source; the window, the state and the cache scope are the
            lists' own filters, drawn by every list's toolbar and dialog. */}
        <SourcePicker onChanged={pickSource} />
      </span>
    </div>
  );
}

function PageTabs(): unknown {
  // The three lists are one tab; whichever mode is on screen keeps it active.
  const active = (MODE_VIEWS as readonly string[]).includes(_dp.view)
    ? "scenes"
    : _dp.view;
  return (
    <Tabs
      className="sdl-dp-tabs"
      active={active}
      onSelect={switchView}
      // A real address per tab: middle click and "open in a new tab" land on
      // the view, and the scenes tab opens the mode it last showed.
      hrefFor={(id: string) =>
        viewHref(id === "scenes" ? _dp.scenesMode || "subscribed" : id)
      }
      entries={[
        ...VIEWS.map((entry) => ({
          id: entry.id,
          label: t(entry.label),
          icon: entry.icon,
        })),
        { id: "settings", label: t("dp.shell.settings"), icon: faCog },
      ]}
    />
  );
}

/** A missing stash-box is one whole-page notice, not one per module. */
function NoBoxNotice(): unknown {
  return (
    <StatePanel
      kind="error"
      message={errText(_dp.err.subscribed)}
      retry={() => {
        _dp.err.subscribed = null;
        ensureData(viewDataKeys(_dp.view), true);
      }}
    >
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          window.open(appUrl("/settings"), "_blank", "noopener,noreferrer");
        }}
      >
        {t("dp.state.openSettings")}
      </Button>
    </StatePanel>
  );
}

/**
 * The views that are components. `page.tsx` renders the one the current view
 * id names; the performer modal is a portal, so it is not in this table.
 */
const VIEW_COMPONENTS: Record<string, (props: { view: string }) => unknown> = {
  overview: OverviewView,
  // One view draws every scenes mode; the table names the modes.
  ...Object.fromEntries(MODE_VIEWS.map((id) => [id, SceneFeedView])),
  performers: PerformersView,
  downloads: DownloadsView,
  performerFilter: PerformerFilterView,
  studioFilter: StudioFilterView,
  tagFilter: TagFilterView,
  settings: SettingsView,
};

/** The converted view, between the page chrome and its content. */
function ViewHost(): unknown {
  const view = _dp.view;
  const Component = VIEW_COMPONENTS[view] || OverviewView;
  const noBox =
    view !== "settings" &&
    view !== "downloads" &&
    !_dp.d.subscribed &&
    (_dp.err.subscribed as { sdlKind?: string } | null)?.sdlKind === "no-box";
  return (
    <div
      className="sdl-dp-content"
      ref={(element: HTMLDivElement | null) => {
        _dp.refs.content = element;
      }}
    >
      {noBox ? <NoBoxNotice /> : <Component view={view} />}
    </div>
  );
}

/** The last location the page looked at, so the poller can tell it changed. */
let locSeen: string | null = null;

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
 * them alone (its list follows the filter values itself). Reloading here
 * blanked the entity header, whose source lives in the `latest` dataset.
 */
function dropPageFilters(): boolean {
  const fallback = defaultSortFor(_dp.view);
  const sortCarried = !sameSort(
    { key: _dp.sortKey, dir: _dp.sortDir },
    fallback
  );
  if (
    _dp.sourceEndpoint === null &&
    !sortCarried &&
    !_dp.search &&
    !_dp.performerSort &&
    _dp.criteria.length === 0
  ) {
    return false;
  }
  _dp.sourceEndpoint = null;
  // A criterion belongs to the list it was applied to: leaving the view must
  // not carry it into the next list's address.
  _dp.criteria = [];
  _dp.sortKey = fallback.key;
  _dp.sortDir = fallback.dir;
  _dp.sortSeed = 0;
  _dp.search = "";
  _dp.performerSort = "";
  _dp.performerSortDir = "asc";
  _dp.performerSeed = null;
  return true;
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
  if (_dp[route.tab] === tab) return;
  _dp[route.tab] = tab;
  // Another tab is another list: its pages and filters are not this one's.
  _dp.page = 1;
  dropPageFilters();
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
 * One-time page start, before the first render: the address the page opened on
 * and the view it names.
 *
 * Nothing is read here — the first layout effect asks for the view's datasets
 * — so this only writes the state and remembers the location it applied. The
 * criteria are read now rather than by a later effect, because a view's
 * seeding effect could otherwise overwrite an address that already names a
 * filter (a back step restoring `c=…`).
 */
function startFromAddress(pathname: string, search: string): void {
  try {
    const address = parseAddress(pathname, search);
    applyAddress(address);
    _dp.view = address.view;
    if (address.mode) _dp.scenesMode = address.mode;
    locSeen = pathname + search;
  } catch {
    /* no location: the default view */
  }
}

/** The host router's history, handed in by the route shell. */
interface PageHistory {
  push(path: string): void;
  replace?(path: string): void;
}
let router: PageHistory | null = null;

/**
 * The datasets a view needs, with the Overview's shared ones forced.
 *
 * The Overview's Latest and Trending modules read the same `newest`/
 * `trending` datasets the paged views read. A paged view may have left a page
 * window (or a filtered read) in one of them, so entering the Overview asks
 * for its own read instead of drawing that window as a module.
 */
const OVERVIEW_SHARED_DATASETS = new Set(["newest", "trending"]);

function ensureViewData(view: string, force: boolean): void {
  const keys = viewDataKeys(view);
  if (view !== "overview") {
    ensureData(keys, force);
    return;
  }
  const shared = keys.filter((key) => OVERVIEW_SHARED_DATASETS.has(key));
  const rest = keys.filter((key) => !OVERVIEW_SHARED_DATASETS.has(key));
  if (shared.length) ensureData(shared, true);
  if (rest.length) ensureData(rest, force);
}

export function switchView(view: string): void {
  // The scenes tab opens the mode it last showed; its three modes are the
  // views the rest of the page (data, pager, address) already knows.
  if (view === "scenes") view = _dp.scenesMode || "subscribed";
  if ((MODE_VIEWS as readonly string[]).includes(view)) {
    _dp.scenesMode = view;
  }
  const changed = _dp.view !== view;
  const wasPage = _dp.page;
  _dp.view = view;
  _dp.page = 1;
  if (changed) {
    // A search's window belongs to the term it was asked for; it is not a
    // list the next mode carries. Opening the search again starts clean.
    delete (_dp.d as Record<string, unknown>).search;
    // The sort and the search belong to the list they were chosen on: another
    // view opens in its own order, with its own (empty) query. The performers
    // view's sort is a list of its own.
    const fallback = defaultSortFor(view);
    _dp.sortKey = fallback.key;
    _dp.sortDir = fallback.dir;
    _dp.sortSeed = 0;
    _dp.search = "";
    _dp.performerSort = "";
    _dp.performerSortDir = "asc";
  }
  // The toolbars' filters belong to the list they were pressed in. Carrying
  // one to another view would make the default look ignored, so a view change
  // starts from the lower layer. A view
  // re-selected in place keeps what it has.
  const dropped = changed ? dropPageFilters() : false;
  // A carried filter changed the read parameters, so this view's datasets are
  // stale and are asked for again; the entity pages' own rows are not datasets
  // and keep painting while their hooks refetch. Re-selecting the view in
  // place resets the page, so a paged list has to re-read that window too —
  // its dataset still holds the page the reader was on.
  ensureViewData(view, changed ? dropped : wasPage > 1);
  notifyPage();
  try {
    // The performer filter is a page of its own; other internal states are
    // not (they keep the current address).
    if (
      routableView(view) ||
      view === "performerFilter" ||
      view === "studioFilter" ||
      view === "tagFilter"
    ) {
      const target = pathForView(view);
      if (router) {
        // The host's router owns the address: its history applies the
        // deployment's basename, and the shell re-renders with a new location.
        router.push(target);
      } else {
        const absolute = appUrl(target);
        if (window.location.pathname !== new URL(absolute).pathname) {
          window.history.pushState({}, "", absolute);
        }
      }
    }
  } catch {
    /* a blocked history write still switches the view on screen */
  }
  try {
    if (_dp.refs.content?.closest(".sdl-dp-page")) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  } catch {
    /* the browser declined the scroll; the view still switched */
  }
}

/**
 * Writes the address without a history entry.
 *
 * The filters and the page number are the state of the list on screen, not
 * steps a reader walks back through; the view itself is the step (that one is
 * pushed). A blocked write still applies the change on screen.
 */
function replaceAddress(target: string): void {
  try {
    if (router?.replace) {
      router.replace(target);
    } else {
      const absolute = appUrl(target);
      if (window.location.pathname + window.location.search !== absolute) {
        window.history.replaceState({}, "", absolute);
      }
    }
  } catch {
    /* a blocked history write still applies the choice on screen */
  }
}

/**
 * Names the source the list views read, in the address (`endpoint=…`).
 *
 * The page layer of the source choice: it belongs to this address, above the
 * session pick and the settings' order, and a view switch drops it with the
 * other page layers. `null` returns to the lower layers.
 */
export function setSourceEndpoint(endpoint: string | null): void {
  const next = String(endpoint ?? "").trim() || null;
  if (_dp.sourceEndpoint === next) return;
  _dp.sourceEndpoint = next;
  // Another source is another list: it opens at page 1, and the address is
  // written with that page (a source switch at page 3 must not read the new
  // source's page 3 while the pager still describes the old one).
  _dp.page = 1;
  replaceAddress(pathForView(_dp.view));
  reloadViewData();
  // The search window is that source's answer, so the same term is asked of
  // the new one (the view watches `searchRun`).
  if (_dp.view === "search" && _dp.search) _dp.searchRun += 1;
  notifyPage();
}

/**
 * Names the list's page in the address (`?p=3`), so a reload or a link opens
 * the page the reader was on. The window is the read's key, so the caller
 * re-reads it (`rereadWindow` in the view); this only moves the number.
 */
export function setPage(page: number): void {
  const next = Math.max(1, Math.floor(Number(page) || 1));
  if (_dp.page === next) return;
  _dp.page = next;
  replaceAddress(pathForView(_dp.view));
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
  if (_dp.search === next) return;
  _dp.search = next;
  _dp.page = 1;
  if (SORT_VIEWS.has(_dp.view) || _dp.view === "performers") {
    replaceAddress(pathForView(_dp.view));
  }
  reloadViewDataForFilter();
  notifyPage();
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
export function submitSearch(query: string): void {
  const next = String(query ?? "").trim();
  if (!next) {
    _dp.search = "";
    _dp.page = 1;
    delete (_dp.d as Record<string, unknown>).search;
    delete (_dp.err as Record<string, unknown>).search;
    replaceAddress(pathForView("search"));
    notifyPage();
    return;
  }
  // A single character is not worth a source request.
  if (next.length < 2) return;
  _dp.search = next;
  _dp.page = 1;
  // The submitted term is the one read that asks the source and replaces the
  // window; every later filter, sort and page reads that window.
  // Asked again on purpose: submitting the same term is a retry, and the
  // view watches this counter rather than the term (which did not change).
  _dp.searchRun += 1;
  replaceAddress(pathForView("search"));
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
  if (_dp.performerSource === mode) return;
  _dp.performerSource = mode;
  _dp.page = 1;
  _dp.search = "";
  const settings = pluginSettingsSnapshot();
  _dp.criteria = defaultPerformerCriteria(settings, {
    libraryLocked: mode === "local",
    includeUpcoming: effectiveIncludeUpcoming(null, settings),
    sceneState: effectiveSceneState(null, settings),
  });
  _dp.performerSort = "";
  _dp.performerSortDir = "asc";
  _dp.performerSeed = null;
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
  if (_dp.performerSort === key && _dp.performerSortDir === dir) return;
  _dp.performerSort = key;
  _dp.performerSortDir = dir;
  // Random needs a seed that outlives the page turn; a new choice draws one.
  // The other sorts carry no seed.
  if (key === "random") {
    _dp.performerSeed = _dp.performerSeed ?? Math.floor(Math.random() * 1e8);
  } else {
    _dp.performerSeed = null;
  }
  _dp.page = 1;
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
  if (_dp.performerSort !== "random") return;
  _dp.performerSeed = Math.floor(Math.random() * 1e8);
  _dp.page = 1;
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
  const criteria = patch.criteria === undefined ? _dp.criteria : patch.criteria;
  // A list the reader clears keeps the bare `c=` marker, the way the scenes
  // lists do: a reload then opens it cleared instead of seeding the settings
  // back. The marker is only written when the patch itself empties the list.
  const nextCriteria =
    patch.criteria !== undefined && !criteria.length ? [""] : criteria;
  const search = patch.search === undefined ? _dp.search : patch.search;
  const sameCriteria =
    nextCriteria.length === _dp.criteria.length &&
    nextCriteria.every((value, index) => value === _dp.criteria[index]);
  if (sameCriteria && search === _dp.search) {
    return;
  }
  _dp.criteria = nextCriteria;
  _dp.search = search;
  _dp.page = 1;
  if (_dp.view === "performers") replaceAddress(pathForView("performers"));
  // Every criterion narrows the list in the store, so its window and total
  // are stale.
  reloadViewData();
  notifyPage();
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
  const sameChoice = _dp.sortKey === key && _dp.sortDir === dir;
  // Picking random again draws a new seed — that is the reshuffle. Any other
  // key carries no seed.
  if (sameChoice && key !== "random") return;
  _dp.sortKey = key;
  _dp.sortDir = dir;
  _dp.sortSeed = key === "random" ? randomSeed() : 0;
  _dp.page = 1;
  if (SORT_VIEWS.has(_dp.view)) replaceAddress(pathForView(_dp.view));
  // Entity pages sort the rows they hold; blanking their datasets would blank
  // the header for no reason (the same rule the other page filters follow).
  reloadViewDataForFilter();
  notifyPage();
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
  _dp.criteria = page.criteria.length ? page.criteria : [""];
  _dp.search = page.search;
  _dp.page = 1;
  if (routableView(_dp.view) || ENTITY_VIEWS.has(_dp.view)) {
    replaceAddress(pathForView(_dp.view));
  }
  reloadViewDataForFilter();
  notifyPage();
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
  const picked = includeUpcoming ?? effectiveIncludeUpcoming(null, settings);
  let model = filterFromPage({ criteria: _dp.criteria }, FilmListFilterOptions);
  model = setReleasedValues(model, picked ? [] : ["released"]);
  _dp.criteria = model.criteriaQueryParams();
  // A different window is a different list: page 1 of it, not page 4.
  _dp.page = 1;
  if (routableView(_dp.view) || ENTITY_VIEWS.has(_dp.view)) {
    replaceAddress(pathForView(_dp.view));
  }
  reloadViewDataForFilter();
  notifyPage();
}

/**
 * The tri-state scene filter, written as the same criterion the dialog uses.
 *
 * `null` writes the setting's value (see `setIncludeUpcoming`); the toolbar
 * and the dialog edit one entry, so they cannot describe different lists.
 */
export function setSceneState(sceneState: SceneStateFilter | null): void {
  const settings = pluginSettingsSnapshot();
  const picked = sceneState ?? effectiveSceneState(null, settings);
  let model = filterFromPage({ criteria: _dp.criteria }, FilmListFilterOptions);
  model = setSceneStateValues(model, [picked]);
  _dp.criteria = model.criteriaQueryParams();
  _dp.page = 1;
  if (routableView(_dp.view) || ENTITY_VIEWS.has(_dp.view)) {
    replaceAddress(pathForView(_dp.view));
  }
  reloadViewDataForFilter();
  notifyPage();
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
  if (!ENTITY_VIEWS.has(_dp.view)) return;
  // A list the reader cleared keeps its empty criteria: seeding here would
  // put the saved window, state and cache scope back on an address that was
  // deliberately emptied.
  if (criteriaCleared(_dp.criteria)) return;
  const settings = pluginSettingsSnapshot();
  if (!settings) return;
  const next = seedEntityCriteriaValues(
    _dp.criteria,
    effectiveIncludeUpcoming(null, settings),
    effectiveSceneState(null, settings),
    effectiveShowOwned(settings)
  );
  if (
    next.length === _dp.criteria.length &&
    next.every((value, index) => value === _dp.criteria[index])
  ) {
    return;
  }
  _dp.criteria = next;
  replaceAddress(pathForView(_dp.view));
  notifyPage();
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
  _dp[route.id] = boxId;
  _dp[route.endpoint] = endpoint;
  if (kind === "performer") {
    const group = _dp.performerGroup as {
      performer?: Record<string, unknown>;
      items?: unknown[];
    } | null;
    if (group?.performer) {
      _dp.performerGroup = {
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
  const path = pathForView(route.view);
  try {
    if (router?.push) router.push(path);
    else window.history.pushState({}, "", appUrl(path));
  } catch {
    /* the address is a convenience */
  }
  notifyPage();
}

/** Drop the current view's datasets so the next read uses the new filter. */
function reloadViewData(): void {
  _dp.d = {};
  _dp.err = {};
  _dp.loading = {};
  ensureData(viewDataKeys(_dp.view), true);
}

/**
 * Re-read what a page-layer filter changed.
 *
 * The scene-feed views carry the filter in their dataset read, so the cached rows
 * are stale and have to go. An entity page does not: its works reader keys on
 * the filter itself (`useEntityWorks`), while the only dataset it wants —
 * `latest` for the subscription cutoff, and for a deep link's group — does not
 * depend on it. Clearing the datasets there would blank the whole page (its
 * header needs `latest`) for no gain.
 */
function reloadViewDataForFilter(): void {
  // Entity pages sort the rows they hold; the search mode narrows its stored
  // window in the store. A filter or sort on the search re-reads that window;
  // only a submitted term asks the source again.
  if (ENTITY_VIEWS.has(_dp.view)) return;
  if (_dp.view === "search") {
    if (_dp.search) void loadDataset("search");
    return;
  }
  reloadViewData();
}

/**
 * Applies the address on screen to the page.
 *
 * One implementation for both followers — the host router's location and the
 * polling fallback. They drifted once: the router path never read the cached
 * list or the list source, so going Back to an address that named them showed
 * the previous scope until a reload.
 *
 * The scalar layers go through `applyAddress`; this decides what they mean for
 * the rows on screen — which lists have to be read again, and whether the view
 * itself switched.
 */
function followAddress(pathname: string, search: string): void {
  const address = parseAddress(pathname, search);
  const changes = applyAddress(address);
  const sameEntity =
    changes.samePerformer && changes.sameStudio && changes.sameTag;
  if (!changes.viewChanged && sameEntity) {
    if (
      changes.sourceChanged ||
      changes.sortChanged ||
      changes.searchChanged ||
      // The performers list is ordered and paged by the store: a new mode,
      // sort or filter is a new read, not a repaint.
      changes.performerChanged ||
      // The filter dialog's criteria are a read as well: the store applies
      // them, so a back step or an edited link re-reads the list.
      changes.criteriaChanged ||
      (changes.pageChanged && PAGED_VIEWS.has(address.view))
    ) {
      // An entity page keeps its datasets: switching its tab re-applies the
      // address's own `endpoint`, and clearing the subscription dataset here
      // blanked the page (its header reads it) on every tab switch on a
      // source-only performer.
      reloadViewDataForFilter();
    }
    if (
      changes.tabChanged ||
      changes.sourceChanged ||
      changes.sortChanged ||
      changes.searchChanged ||
      changes.performerChanged ||
      changes.criteriaChanged ||
      changes.pageChanged
    ) {
      notifyPage();
    }
    return;
  }
  _dp.view = address.view;
  if (address.mode) _dp.scenesMode = address.mode;
  if (changes.resetPerformerGroup) _dp.performerGroup = null;
  ensureViewData(address.view, false);
  notifyPage();
}

/**
 * Follows the address on screen.
 *
 * A host router hands the page its location as a prop and the page reacts to
 * that; older Stash builds expose no router hooks, so the page polls the
 * window instead (what it always did). Both end in `followAddress`.
 */
function useAddressSync(location?: {
  pathname?: string;
  search?: string;
}): void {
  const pathname = location?.pathname;
  const search = location?.search;
  React.useEffect(() => {
    if (pathname === undefined) return;
    followAddress(pathname, String(search || ""));
  }, [pathname, search]);
  const polling = !location;
  React.useEffect(() => {
    if (!polling) return;
    const id = setInterval(syncViewFromLocation, 1000);
    return () => clearInterval(id);
  }, [polling]);
}

/**
 * The polling fallback: the window's location has changed (a nav badge linked
 * to a view, Back was pressed). The page is not remounted, so it follows here.
 */
export function syncViewFromLocation(): void {
  let pathname = "";
  let search = "";
  try {
    pathname = String(window.location.pathname || "");
    search = String(window.location.search || "");
  } catch {
    return;
  }
  const where = pathname + search;
  if (where === locSeen) return;
  locSeen = where;
  followAddress(pathname, search);
}

export interface PageRouteProps {
  location?: { pathname?: string; search?: string };
  history?: PageHistory;
}

export function Page(props: PageRouteProps = {}): unknown {
  usePageVersion();
  const [started] = React.useState(() => {
    startFromAddress(
      props.location?.pathname ?? String(window.location.pathname || ""),
      props.location?.search ?? String(window.location.search || "")
    );
    return true;
  });
  void started;

  // The route shell hands in the host router. It is the only writer of the
  // address; the page follows its location instead of polling the window.
  React.useEffect(() => {
    router = props.history ?? null;
    return () => {
      router = null;
    };
  }, [props.history]);

  // A page opens at the top, as Stash's own pages do
  // (`useScrollToTopOnMount`). Without it, arriving from a scrolled page —
  // Stash's settings card, for one — keeps that page's scroll position and
  // the page opens somewhere in its middle.
  React.useEffect(() => {
    try {
      window.scrollTo(0, 0);
    } catch {
      /* a host that cannot scroll still shows the page */
    }
  }, []);

  // The host router's location, or the window when there is none.
  useAddressSync(props.location);

  React.useLayoutEffect(() => {
    // Measured after mount, so the sticky offset uses a laid-out Stash header.
    syncStickyEnv();
    // A converted view does not go through `paintView`, which is where the
    // other views ask for their data; the first load is started here. A later
    // view switch starts its own (`switchView`).
    ensureViewData(_dp.view, false);
    // The subscription feed is the `Sync` task's, and it is only asked for
    // when it is due; the two source lists refresh on the configured interval
    // when they are read, so opening the page forces nothing (doc/todo.md
    // #24 — the refresh button's own meaning is still open).
    // A Sync just ran: the rows on screen are stale but still worth reading.
    // They stay until the re-read lands, and the status line says so.
    void syncIfDue().then((ran) => {
      if (!ran || !_dp.refs.content?.isConnected) return;
      refreshDatasets(viewDataKeys(_dp.view));
      notifyPage();
    });
  }, []);

  // Width changes only: the overview's row trim needs a real layout width. The
  // address bar hiding on a phone changes the height alone, and repainting for
  // that would reset the scroll position.
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastWidth = window.innerWidth;
    const onResize = () => {
      const width = window.innerWidth;
      if (Math.abs(width - lastWidth) < 2) return;
      lastWidth = width;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (_dp.refs.content?.isConnected && _dp.view === "overview") {
          notifyPage();
        }
      }, 200);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      clearTimeout(timer);
    };
  }, []);

  return (
    <div
      className="sdl-dp-page"
      ref={(element: HTMLDivElement | null) => {
        _dp.refs.page = element;
      }}
    >
      <PageHead />
      <ViewHost />
    </div>
  );
}
