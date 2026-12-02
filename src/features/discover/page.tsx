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
  criteriaFromSearch,
  filterFromPage,
  filterNeedsCache,
  filterToPage,
  withCriteriaParams,
} from "@/ui/scene-filter/host";
import type { ListFilterModel } from "@/native/filter/filter";

import { syncStickyEnv } from "@/features/discover/sticky";
import { syncIfDue } from "./data/live";
import { seedEntityCriteriaValues } from "./data/entity-criteria";
import {
  defaultPerformerCriteria,
  sessionPerformerCriteria,
} from "./data/performer-filter";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { effectiveIncludeUpcoming } from "@/config/released-preference";
import {
  effectiveSceneState,
  type SceneStateFilter,
} from "@/config/scene-state";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import {
  setCachedOnly,
  setReleasedValues,
  setSceneStateValues,
} from "@/ui/scene-filter/criteria";
import { pageFromSearch, withPageParam, withSourceParam } from "@/lib/url";
import { ensureData, refreshDatasets, viewDataKeys } from "./page-data";
import {
  dpPrefs,
  dpSetPrefs,
  notifyPage,
  pageState as _dp,
  pageVersion,
  subscribePage,
  toNum,
} from "./state";
import { CachePicker } from "./ui/cache-picker";
import { SourcePicker } from "./ui/source-picker";
import { ReleasedPicker } from "./ui/released-picker";
import { SceneStatePicker } from "./ui/scene-state-picker";
import { StateBox, errText } from "./ui/status";
import { Tabs } from "./ui/tabs";
import { effectiveCacheOnly } from "@/config/cache-preference";
import { searchFromSearch, withSearchParam } from "@/config/search";
import {
  DEFAULT_PERFORMER_SOURCE,
  defaultPerformerDir,
  performerSeedFromSearch,
  performerSortFromSearch,
  performerSourceFromSearch,
  withPerformerModeParam,
  withPerformerSeedParam,
  withPerformerSortParams,
  type PerformerSortDir,
  type PerformerSortKey,
  type PerformerSource,
} from "@/config/performer-route";
import {
  defaultSortFor,
  randomSeed,
  sameSort,
  sortAllowed,
  sortFromSearch,
  withSortParams,
  type SortDir,
  type SortKey,
} from "@/config/sort";
import { DISCOVER_PATH } from "@/constants";
import { EXTRA_VIEWS, MODE_VIEWS, VIEWS } from "./views/nav";
import { SceneFeedView } from "./views/scene-feed";
import { OverviewView } from "./views/overview";
import { PerfFilterView } from "./views/perf-panel";
import { StudioFilterView } from "./views/studio-panel";
import { TagFilterView } from "./views/tag-panel";
import { PerformersView } from "./views/performers";
import { DownloadsView } from "./views/downloads";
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
        {/* The source first, then the three filters in the order every toolbar
            draws them: released, cached, state. */}
        <SourcePicker onChanged={pickSource} />
        <ReleasedPicker />
        <CachePicker />
        <SceneStatePicker />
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
    <StateBox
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
    </StateBox>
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
  perfFilter: PerfFilterView,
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

// ─── Page start and navigation ────────────────────────────────────────────

/** The last location the page looked at, so the poller can tell it changed. */
let locSeen: string | null = null;

/** The scenes tab's URL modes, and the internal views they name. */
const SCENE_MODES: Record<string, string> = {
  subscribed: "subscribed",
  newest: "newest",
  trending: "trending",
  cached: "cached",
  search: "search",
};

/** `?mode=subscribed|newest|trending` -> the internal view; default subscribed. */
function modeFromSearch(search: string): string {
  const match = /[?&]mode=([a-z]+)/i.exec(search || "");
  const mode = match ? String(match[1]).toLowerCase() : "";
  return SCENE_MODES[mode] || "subscribed";
}

/** The internal view as the address names it. */
function modeParam(view: string): string {
  if (view === "trending" || view === "cached" || view === "search") {
    return view;
  }
  return view === "newest" ? "newest" : "subscribed";
}

/** `/plugins/stashDiscoverLite/scenes` -> a scenes mode; the root -> `overview`. */
export function viewFromPath(pathname: string): string | null {
  // The deployment may carry a base path (`/stash`), so find the page's own
  // segment rather than assuming the path starts with it.
  const at = pathname.indexOf(DISCOVER_PATH);
  const rest = at >= 0 ? pathname.slice(at + DISCOVER_PATH.length) : "";
  const candidate = rest.replace(/^\/+/, "").split("/")[0] ?? "";
  if (candidate === "performer") return "perfFilter";
  if (candidate === "studio") return "studioFilter";
  if (candidate === "tag") return "tagFilter";
  if (!candidate) return "overview";
  // The scenes tab names its mode in the query (`?mode=…`); there is no
  // second address for the lists, and an old one is just unknown now.
  if (candidate === "scenes") {
    return modeFromSearch(String(window.location.search || ""));
  }
  return EXTRA_VIEWS[candidate] || VIEWS.some((entry) => entry.id === candidate)
    ? candidate
    : "overview";
}

/** `?endpoint=...` on a performer page: the source the card came from. */
export function endpointFromSearch(search: string): string | null {
  const match = /[?&]endpoint=([^&]+)/i.exec(search || "");
  return match ? decodeURIComponent(match[1] ?? "") : null;
}

/** `/performer/<stash id>` -> the id; null when the path names no performer. */
export function performerIdFromPath(pathname: string): string | null {
  const at = pathname.indexOf(DISCOVER_PATH);
  const rest = at >= 0 ? pathname.slice(at + DISCOVER_PATH.length) : "";
  const parts = rest.replace(/^\/+/, "").split("/");
  if (parts[0] !== "performer") return null;
  const id = parts[1] ? decodeURIComponent(parts[1]) : "";
  return id || null;
}

/** The performer page's tabs, in Stash's own naming (`/performers/<id>/<tab>`). */
export const PERF_TABS = ["recent", "scenes", "costars"] as const;

/** `/performer/<stash id>/<tab>` -> the tab; null when the path names none. */
export function perfTabFromPath(pathname: string): string | null {
  if (!performerIdFromPath(pathname)) return null;
  const at = pathname.indexOf(DISCOVER_PATH);
  const rest = at >= 0 ? pathname.slice(at + DISCOVER_PATH.length) : "";
  const parts = rest.replace(/^\/+/, "").split("/");
  const tab = parts[2] ? decodeURIComponent(parts[2]) : "";
  return (PERF_TABS as readonly string[]).includes(tab) ? tab : null;
}

/** `/studio/<stash id>` -> the id; null when the path names no studio. */
export function studioIdFromPath(pathname: string): string | null {
  const at = pathname.indexOf(DISCOVER_PATH);
  const rest = at >= 0 ? pathname.slice(at + DISCOVER_PATH.length) : "";
  const parts = rest.replace(/^\/+/, "").split("/");
  if (parts[0] !== "studio") return null;
  const id = parts[1] ? decodeURIComponent(parts[1]) : "";
  return id || null;
}

/** The studio page's tabs, the same two the performer page has. */
export const STUDIO_TABS = ["recent", "scenes"] as const;

/** `/studio/<stash id>/<tab>` -> the tab; null when the path names none. */
export function studioTabFromPath(pathname: string): string | null {
  if (!studioIdFromPath(pathname)) return null;
  const at = pathname.indexOf(DISCOVER_PATH);
  const rest = at >= 0 ? pathname.slice(at + DISCOVER_PATH.length) : "";
  const parts = rest.replace(/^\/+/, "").split("/");
  const tab = parts[2] ? decodeURIComponent(parts[2]) : "";
  return (STUDIO_TABS as readonly string[]).includes(tab) ? tab : null;
}

/** `/tag/<stash id>` -> the id; null when the path names no tag. */
export function tagIdFromPath(pathname: string): string | null {
  const at = pathname.indexOf(DISCOVER_PATH);
  const rest = at >= 0 ? pathname.slice(at + DISCOVER_PATH.length) : "";
  const parts = rest.replace(/^\/+/, "").split("/");
  if (parts[0] !== "tag") return null;
  const id = parts[1] ? decodeURIComponent(parts[1]) : "";
  return id || null;
}

/** The tag page's tabs, the same two the performer page has. */
export const TAG_TABS = ["recent", "scenes"] as const;

/** `/tag/<stash id>/<tab>` -> the tab; null when the path names none. */
export function tagTabFromPath(pathname: string): string | null {
  if (!tagIdFromPath(pathname)) return null;
  const at = pathname.indexOf(DISCOVER_PATH);
  const rest = at >= 0 ? pathname.slice(at + DISCOVER_PATH.length) : "";
  const parts = rest.replace(/^\/+/, "").split("/");
  const tab = parts[2] ? decodeURIComponent(parts[2]) : "";
  return (TAG_TABS as readonly string[]).includes(tab) ? tab : null;
}

function routableView(view: string): boolean {
  return (
    (MODE_VIEWS as readonly string[]).includes(view) ||
    !!EXTRA_VIEWS[view] ||
    VIEWS.some((entry) => entry.id === view)
  );
}

/** The views that read one window per page; the others page locally. */
const PAGED_VIEWS = new Set(["subscribed", "newest", "trending", "cached"]);

/**
 * The views whose address carries the list's page (`?p=`).
 *
 * Every list has one, however it pages: the scene-feed views read a window from
 * the store, and the entity pages slice a list they already hold. The number
 * lives in one place so the shell can write it back without erasing it, and
 * so a reload or a link opens the page the reader was on.
 */
const ENTITY_VIEWS = new Set(["perfFilter", "studioFilter", "tagFilter"]);

// The search pages the window it fetched locally, but the page still rides in
// the address (`?p=`): a reload or a link opens the page the reader was on.
const PAGE_VIEWS = new Set([
  ...PAGED_VIEWS,
  ...ENTITY_VIEWS,
  "performers",
  "search",
]);

/** The views whose address names a sort (every list, not overview/settings). */
const SORT_VIEWS = new Set([...MODE_VIEWS, ...ENTITY_VIEWS]);

/**
 * The views that carry the page-layer source in the address.
 *
 * The search is a question for one source, so its address names which one —
 * without it a deep link (or a source picked on the page) would fall back to
 * the settings' first source between typing a term and submitting it.
 */
// Every view whose read is one source names it: the cached list reads the
// selected source's stored rows too (its toolbar draws the same switch), so
// dropping the parameter there left the address describing another list.
const SOURCE_VIEWS = new Set([
  "subscribed",
  "newest",
  "trending",
  "cached",
  "performers",
  "search",
]);

/** The address a view is shown at, the page and the filters included. */
/**
 * Whether the cache switch is on because a criterion needs stored rows.
 *
 * Kept beside the functions rather than in the page state: it is not a
 * preference, it is the answer to "who turned this on", and it must not
 * survive into an address the reader can edit.
 */
let criteriaForcedCache = false;

export function pathForView(view: string): string {
  // The performers view has its own mode/search/sort/page set; the scene
  // filters below do not apply to it.
  if (view === "performers") {
    if (view !== _dp.view) return viewPath(view);
    let performers = viewPath(view);
    performers = withPerformerModeParam(performers, _dp.perfSource);
    performers = withSearchParam(performers, _dp.search);
    performers = withPerformerSortParams(
      performers,
      _dp.perfSort,
      _dp.perfSortDir
    );
    performers = withPerformerSeedParam(performers, _dp.perfSeed);
    // The release window, the scene state and the library are criteria now,
    // so the address carries them as `c=` like every other filter.
    performers = withCriteriaParams(performers, _dp.criteria);
    performers = withPageParam(performers, _dp.page);
    return withSourceParam(performers, _dp.sourceEndpoint);
  }
  // The window, the state and the cache scope are criteria (`c=`), written
  // with the other criteria below.
  const filtered = viewPath(view);
  // The sort and the search name the list on screen; an address built for
  // another view (a tab helper, a stale caller) must not borrow them, and a
  // sort key that view does not offer is not written.
  let base = filtered;
  if (SORT_VIEWS.has(view) && view === _dp.view) {
    base = withCriteriaParams(withSearchParam(base, _dp.search), _dp.criteria);
    if (sortAllowed(view, _dp.sortKey)) {
      base = withSortParams(
        base,
        { key: _dp.sortKey, dir: _dp.sortDir, seed: _dp.sortSeed },
        defaultSortFor(view)
      );
    }
  }
  // The page-layer source belongs to the windowed views, which choose it on
  // the page; an entity page names the source its card came from through
  // `endpoint` in `viewPath`, so the two never mix. The page is every list's.
  let target = base;
  if (SOURCE_VIEWS.has(view)) {
    target = withSourceParam(target, _dp.sourceEndpoint);
  }
  if (PAGE_VIEWS.has(view)) target = withPageParam(target, _dp.page);
  return target;
}

/**
 * A view's clean address, for a link that has to be openable elsewhere.
 *
 * The page drops its filters when the view changes, so a link carries the
 * view alone; `appUrl` adds wherever Stash is mounted.
 */
export function viewHref(view: string, search = ""): string {
  const path = viewPath(view);
  const query = String(search || "").replace(/^\?/, "");
  return appUrl(query ? `${path}?${query}` : path);
}

/** The view's own address, before the page-layer parameters are added. */
function viewPath(view: string): string {
  if (view === "perfFilter") {
    const group = _dp.perfGroup as
      | { performer?: { stashId?: string } }
      | null
      | undefined;
    const id = group?.performer?.stashId || _dp.perfId;
    if (!id) return `${DISCOVER_PATH}/performers`;
    // The tab is a path segment, as it is on Stash's own performer page.
    const tab = _dp.perfTab ? `/${encodeURIComponent(_dp.perfTab)}` : "";
    const suffix = _dp.perfEndpoint
      ? `?endpoint=${encodeURIComponent(_dp.perfEndpoint)}`
      : "";
    return `${DISCOVER_PATH}/performer/${encodeURIComponent(id)}${tab}${suffix}`;
  }
  if (view === "studioFilter") {
    const id = _dp.studioId;
    if (!id) return `${DISCOVER_PATH}/performers`;
    const tab = _dp.studioTab ? `/${encodeURIComponent(_dp.studioTab)}` : "";
    const suffix = _dp.studioEndpoint
      ? `?endpoint=${encodeURIComponent(_dp.studioEndpoint)}`
      : "";
    return `${DISCOVER_PATH}/studio/${encodeURIComponent(id)}${tab}${suffix}`;
  }
  if (view === "tagFilter") {
    const id = _dp.tagId;
    if (!id) return `${DISCOVER_PATH}/performers`;
    const tab = _dp.tagTab ? `/${encodeURIComponent(_dp.tagTab)}` : "";
    const suffix = _dp.tagEndpoint
      ? `?endpoint=${encodeURIComponent(_dp.tagEndpoint)}`
      : "";
    return `${DISCOVER_PATH}/tag/${encodeURIComponent(id)}${tab}${suffix}`;
  }
  if (view === "scenes") {
    return `${DISCOVER_PATH}/scenes?mode=${modeParam(_dp.scenesMode || "subscribed")}`;
  }
  if ((MODE_VIEWS as readonly string[]).includes(view)) {
    return `${DISCOVER_PATH}/scenes?mode=${modeParam(view)}`;
  }
  if (!routableView(view) || view === "overview") return DISCOVER_PATH;
  return `${DISCOVER_PATH}/${view}`;
}

/**
 * Drops the toolbars' page layers when the list on screen changes.
 *
 * Both filters have three layers (page, session, default): the toolbar writes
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
    _dp.includeUpcoming === null &&
    _dp.sceneState === null &&
    _dp.sourceEndpoint === null &&
    _dp.cacheOnly === null &&
    !sortCarried &&
    !_dp.search &&
    !_dp.perfSort &&
    _dp.criteria.length === 0
  ) {
    return false;
  }
  _dp.includeUpcoming = null;
  _dp.sceneState = null;
  _dp.sourceEndpoint = null;
  // A criterion belongs to the list it was applied to: leaving the view must
  // not carry it into the next list's address.
  _dp.criteria = [];
  criteriaForcedCache = false;
  _dp.cacheOnly = null;
  _dp.sortKey = fallback.key;
  _dp.sortDir = fallback.dir;
  _dp.sortSeed = 0;
  _dp.search = "";
  _dp.perfSort = "";
  _dp.perfSortDir = "asc";
  _dp.perfSeed = null;
  return true;
}

/**
 * Switches the performer page's tab and names it in the address.
 *
 * Stash's own performer page does the same (`history.replace`, not push): the
 * back button leaves the page instead of stepping through its tabs.
 */
export function switchPerfTab(tab: string): void {
  if (!(PERF_TABS as readonly string[]).includes(tab)) return;
  if (_dp.perfTab === tab) return;
  _dp.perfTab = tab;
  // Another tab is another list: its pages are not this one's.
  _dp.page = 1;
  dropPageFilters();
  try {
    const target = pathForView("perfFilter");
    if (router?.replace) {
      router.replace(target);
    } else {
      window.history.replaceState({}, "", appUrl(target));
    }
  } catch {
    /* a blocked history write still switches the tab on screen */
  }
  notifyPage();
}

/**
 * Switches the studio page's tab and names it in the address, the way the
 * performer page does.
 */
export function switchStudioTab(tab: string): void {
  if (!(STUDIO_TABS as readonly string[]).includes(tab)) return;
  if (_dp.studioTab === tab) return;
  _dp.studioTab = tab;
  _dp.page = 1;
  dropPageFilters();
  try {
    const target = pathForView("studioFilter");
    if (router?.replace) {
      router.replace(target);
    } else {
      window.history.replaceState({}, "", appUrl(target));
    }
  } catch {
    /* a blocked history write still switches the tab on screen */
  }
  notifyPage();
}

/**
 * Switches the tag page's tab and names it in the address, the way the other
 * entity pages do.
 */
export function switchTagTab(tab: string): void {
  if (!(TAG_TABS as readonly string[]).includes(tab)) return;
  if (_dp.tagTab === tab) return;
  _dp.tagTab = tab;
  _dp.page = 1;
  dropPageFilters();
  try {
    const target = pathForView("tagFilter");
    if (router?.replace) {
      router.replace(target);
    } else {
      window.history.replaceState({}, "", appUrl(target));
    }
  } catch {
    /* a blocked history write still switches the tab on screen */
  }
  notifyPage();
}

/**
 * One-time page start, before the first render: persisted preferences back
 * into the state and the view the address names.
 */
function beginPage(pathname: string): void {
  try {
    _dp.perfId = performerIdFromPath(pathname || "");
    _dp.perfTab = perfTabFromPath(pathname || "");
    _dp.perfEndpoint = endpointFromSearch(String(window.location.search || ""));
    _dp.studioId = studioIdFromPath(pathname || "");
    _dp.studioTab = studioTabFromPath(pathname || "");
    _dp.studioEndpoint = endpointFromSearch(
      String(window.location.search || "")
    );
    _dp.tagId = tagIdFromPath(pathname || "");
    _dp.tagTab = tagTabFromPath(pathname || "");
    _dp.tagEndpoint = endpointFromSearch(String(window.location.search || ""));
    _dp.sourceEndpoint = endpointFromSearch(
      String(window.location.search || "")
    );
    _dp.view = viewFromPath(pathname || "") ?? "overview";
    if ((MODE_VIEWS as readonly string[]).includes(_dp.view)) {
      _dp.scenesMode = _dp.view;
    }
    // A list address may name the page it opens on (`?p=3`); the first read
    // asks for that window, so nothing has to be applied afterwards.
    _dp.page = PAGE_VIEWS.has(_dp.view)
      ? (pageFromSearch(String(window.location.search || "")) ?? 1)
      : 1;
    const picked = sortFromSearch(String(window.location.search || ""));
    const fallback = defaultSortFor(_dp.view);
    const usable = picked && sortAllowed(_dp.view, picked.key) ? picked : null;
    _dp.sortKey = usable?.key ?? fallback.key;
    _dp.sortDir = usable?.dir ?? fallback.dir;
    _dp.sortSeed = usable?.seed ?? 0;
    _dp.search = searchFromSearch(String(window.location.search || "")) ?? "";
    // The filter dialog's criteria are an address layer too. They are read
    // here, before the first render, because the view's seeding effect runs
    // before this page's own address sync: an empty list would let the saved
    // defaults overwrite an address that already names a filter (a back step
    // restoring `c=…`).
    _dp.criteria = criteriaFromSearch(String(window.location.search || ""));
    if (_dp.view === "performers") {
      _dp.perfSource =
        performerSourceFromSearch(String(window.location.search || "")) ??
        DEFAULT_PERFORMER_SOURCE;
      const performerSort = performerSortFromSearch(
        String(window.location.search || "")
      );
      _dp.perfSort = performerSort?.key ?? "";
      _dp.perfSortDir = performerSort?.dir ?? defaultPerformerDir(_dp.perfSort);
      _dp.perfSeed =
        _dp.perfSort === "random"
          ? performerSeedFromSearch(String(window.location.search || ""))
          : null;
    }
    locSeen =
      String(window.location.pathname || "") +
      String(window.location.search || "");
  } catch {
    /* no location: the default view */
  }
  const prefs = dpPrefs();
  const size = toNum(prefs.csize, 1);
  _dp.csize = size >= 0 && size <= 2 ? size : 1;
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
    _dp.perfSort = "";
    _dp.perfSortDir = "asc";
  }
  // The toolbars' filters belong to the list they were pressed in. Carrying
  // one to another view would make the session pick — or the default behind
  // it — look ignored, so a view change starts from the lower layers. A view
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
      view === "perfFilter" ||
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
  if (_dp.perfSource === mode) return;
  _dp.perfSource = mode;
  _dp.page = 1;
  _dp.search = "";
  const settings = pluginSettingsSnapshot();
  _dp.criteria = defaultPerformerCriteria(settings, {
    libraryLocked: mode === "local",
    includeUpcoming: effectiveIncludeUpcoming(null, settings),
    sceneState: effectiveSceneState(null, settings),
  });
  _dp.perfSort = "";
  _dp.perfSortDir = "asc";
  _dp.perfSeed = null;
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
  if (_dp.perfSort === key && _dp.perfSortDir === dir) return;
  _dp.perfSort = key;
  _dp.perfSortDir = dir;
  // Random needs a seed that outlives the page turn; a new choice draws one.
  // The other sorts carry no seed.
  if (key === "random") {
    _dp.perfSeed = _dp.perfSeed ?? Math.floor(Math.random() * 1e8);
  } else {
    _dp.perfSeed = null;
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
  if (_dp.perfSort !== "random") return;
  _dp.perfSeed = Math.floor(Math.random() * 1e8);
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
  const search = patch.search === undefined ? _dp.search : patch.search;
  const sameCriteria =
    criteria.length === _dp.criteria.length &&
    criteria.every((value, index) => value === _dp.criteria[index]);
  if (sameCriteria && search === _dp.search) {
    return;
  }
  _dp.criteria = criteria;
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
 * The saved window, state and cache scope, as the address encodes them.
 *
 * A list whose criteria are empty is read with these (`resolveBase` seeds
 * them), so a dialog that clears every criterion writes the same answer; the
 * address then describes the list the reader is looking at.
 */
function seededListCriteria(): string[] {
  const settings = pluginSettingsSnapshot();
  let model = filterFromPage({ criteria: [] }, FilmListFilterOptions);
  model = setReleasedValues(
    model,
    effectiveIncludeUpcoming(_dp.includeUpcoming, settings) ? [] : ["released"]
  );
  model = setSceneStateValues(model, [
    effectiveSceneState(_dp.sceneState, settings),
  ]);
  model = setCachedOnly(model, effectiveCacheOnly(_dp.cacheOnly, settings));
  return model.criteriaQueryParams();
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
  // "Remove all" asks for the saved defaults, not for a list without a
  // window, state or cache scope: the read re-seeds those when the criteria
  // are empty, so write the same values here. Otherwise the toolbar and the
  // address describe a different list from the one on screen.
  _dp.criteria = page.criteria.length ? page.criteria : seededListCriteria();
  _dp.search = page.search;
  _dp.page = 1;
  if (page.perPage > 0) dpSetPrefs({ perPage: page.perPage });
  if (filterNeedsCache({ criteria: page.criteria })) {
    _dp.cacheOnly = true;
    criteriaForcedCache = true;
  } else if (criteriaForcedCache) {
    // The criteria were the only reason this list read the store; dropping
    // the last one returns it to the source, as native does.
    _dp.cacheOnly = false;
    criteriaForcedCache = false;
  }
  if (routableView(_dp.view) || ENTITY_VIEWS.has(_dp.view)) {
    replaceAddress(pathForView(_dp.view));
  }
  reloadViewDataForFilter();
  notifyPage();
}

/**
 * Changes the page layer of the released filter and re-reads the view.
 *
 * `null` drops the address's parameter, so the session pick or the setting
 * answers again (the head button uses that: a session choice must not be
 * shadowed by a parameter left on the page). Views whose address carries no
 * filter (overview, settings) keep it on screen and only re-read.
 */
function syncPerformerSessionFilters(): void {
  const settings = pluginSettingsSnapshot();
  if (_dp.view === "performers") {
    _dp.criteria = sessionPerformerCriteria(
      _dp.criteria,
      effectiveIncludeUpcoming(_dp.includeUpcoming, settings),
      effectiveSceneState(_dp.sceneState, settings)
    );
    return;
  }
  // The scenes lists and the entity pages read the same two choices as
  // criteria; a session pick rewrites them on the list on screen.
  if (
    !(MODE_VIEWS as readonly string[]).includes(_dp.view) &&
    !ENTITY_VIEWS.has(_dp.view)
  ) {
    return;
  }
  const includeUpcoming = effectiveIncludeUpcoming(
    _dp.includeUpcoming,
    settings
  );
  const sceneState = effectiveSceneState(_dp.sceneState, settings);
  let model = filterFromPage({ criteria: _dp.criteria }, FilmListFilterOptions);
  model = setReleasedValues(model, includeUpcoming ? [] : ["released"]);
  model = setSceneStateValues(model, [sceneState]);
  _dp.criteria = model.criteriaQueryParams();
}

export function setIncludeUpcoming(includeUpcoming: boolean | null): void {
  _dp.includeUpcoming = includeUpcoming;
  syncPerformerSessionFilters();
  // A different window is a different list: page 1 of it, not page 4.
  _dp.page = 1;
  if (routableView(_dp.view) || ENTITY_VIEWS.has(_dp.view)) {
    replaceAddress(pathForView(_dp.view));
  }
  reloadViewDataForFilter();
  notifyPage();
}

/**
 * Sets the cache scope and re-reads the list.
 *
 * The scope is a criterion on the scenes lists, like the window and the
 * state. Null drops the page layer, so the session pick or the setting
 * answers again (the head button uses that). A different data scope is a
 * different list: page 1 of it.
 */
export function setCacheOnly(cacheOnly: boolean | null): void {
  _dp.cacheOnly = cacheOnly;
  if ((MODE_VIEWS as readonly string[]).includes(_dp.view)) {
    const settings = pluginSettingsSnapshot();
    const picked =
      cacheOnly === null ? effectiveCacheOnly(null, settings) : cacheOnly;
    let model = filterFromPage(
      { criteria: _dp.criteria },
      FilmListFilterOptions
    );
    model = setCachedOnly(model, picked);
    _dp.criteria = model.criteriaQueryParams();
  }
  _dp.page = 1;
  if (routableView(_dp.view) || ENTITY_VIEWS.has(_dp.view)) {
    replaceAddress(pathForView(_dp.view));
  }
  reloadViewDataForFilter();
  notifyPage();
}

/**
 * The tri-state scene filter's page layer: normal, wanted or ignored.
 *
 * Same shape as the released filter above: the address carries the page layer
 * and the shell re-reads the view. A value (normal included) is written to the
 * parameter; null drops it, so the session pick and the setting answer.
 */
export function setSceneState(sceneState: SceneStateFilter | null): void {
  // No early return when the page layer is already this value: the session
  // picker passes null on every press, and the value in use changed under it.
  // The reload is what makes the view re-resolve page → session → default.
  _dp.sceneState = sceneState;
  syncPerformerSessionFilters();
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
 * the session pick and the setting — the layers the toolbar buttons edit —
 * and writes the address, so a reload or a shared link carries the filter.
 * Only the missing two are filled: a link that names one keeps it.
 *
 * Called once per mount, after the settings have landed (the view's filter
 * hook); the entity pages' rows re-read through their own hook, so this only
 * moves the state and the address.
 */
export function seedEntityCriteria(): void {
  if (!ENTITY_VIEWS.has(_dp.view)) return;
  const settings = pluginSettingsSnapshot();
  if (!settings) return;
  const next = seedEntityCriteriaValues(
    _dp.criteria,
    effectiveIncludeUpcoming(_dp.includeUpcoming, settings),
    effectiveSceneState(_dp.sceneState, settings)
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
  kind: "performer" | "studio" | "tag",
  boxId: string,
  endpoint: string
): void {
  // The same entity on another source is the same page. Carry what is painted
  // over with the new id: the local record (and its other source links) stays
  // the same, so the header and the source switch keep their links while the
  // new source's profile and list load behind them. The old source's rows are
  // dropped — they are not this source's list.
  if (kind === "performer") {
    _dp.perfId = boxId;
    _dp.perfEndpoint = endpoint;
    const group = _dp.perfGroup as {
      performer?: Record<string, unknown>;
      items?: unknown[];
    } | null;
    if (group?.performer) {
      _dp.perfGroup = {
        ...group,
        performer: { ...group.performer, stashId: boxId },
        items: [],
      };
    }
  } else if (kind === "studio") {
    _dp.studioId = boxId;
    _dp.studioEndpoint = endpoint;
  } else {
    _dp.tagId = boxId;
    _dp.tagEndpoint = endpoint;
  }
  // The address is the page's own: the tab, the criteria, the search, the
  // sort and the page ride with it, so switching the source keeps everything
  // the reader had chosen (a hand-built path dropped all of them and the
  // address sync then reset the list).
  const view =
    kind === "performer"
      ? "perfFilter"
      : kind === "studio"
        ? "studioFilter"
        : "tagFilter";
  const path = pathForView(view);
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
  // The search mode holds one page the reader asked for: its filters and its
  // sort narrow that window in place, so nothing has to be read again.
  if (!ENTITY_VIEWS.has(_dp.view) && _dp.view !== "search") reloadViewData();
}

/**
 * React Router changes only the search string when a nav badge links to a
 * view, so the page is not remounted; the entry polls this.
 */
/** What applying an address's page-layer filters changed. */
export interface AddressFilterChanges {
  sourceChanged: boolean;
  sortChanged: boolean;
  searchChanged: boolean;
  /** The filter dialog's criteria, in the address as `c=`. */
  criteriaChanged: boolean;
}

/**
 * The page-layer filters an address names, applied to `_dp`.
 *
 * One implementation for both followers of the address — the router effect and
 * the polling fallback. They drifted once: the router path never read `cached`
 * or the list source, so going Back to an address that named them showed the
 * previous scope until a reload.
 */
export function applyAddressFilters(
  view: string,
  search: string
): AddressFilterChanges {
  // The list's source. On an entity page the same `endpoint` parameter names
  // the entity's own source, which the per-entity fields read as well.
  const sourceEndpoint = endpointFromSearch(search);
  const sourceChanged = sourceEndpoint !== _dp.sourceEndpoint;
  _dp.sourceEndpoint = sourceEndpoint;

  // The list's order is a page layer too (config/sort). An address that names
  // none — another entity, another tab — opens in the view's own order.
  const pickedSort = sortFromSearch(search);
  const fallbackSort = defaultSortFor(view);
  const sort =
    pickedSort && sortAllowed(view, pickedSort.key) ? pickedSort : fallbackSort;
  const sortChanged = !sameSort(
    { key: _dp.sortKey, dir: _dp.sortDir, seed: _dp.sortSeed },
    sort
  );
  _dp.sortKey = sort.key;
  _dp.sortDir = sort.dir;
  _dp.sortSeed = sort.seed ?? 0;

  // The search is a page layer too. On the search mode it is the term the
  // window was asked for, so a new one (Back, Forward, an edited link) is a
  // new read — the view watches `searchRun`.
  const query = searchFromSearch(search) ?? "";
  const searchChanged = query !== _dp.search;
  _dp.search = query;
  if (searchChanged && view === "search" && query) _dp.searchRun += 1;

  // The filter dialog's criteria are a page layer as well: an address that
  // names none (another view, a back step) is a list without them.
  const criteria = criteriaFromSearch(search);
  const criteriaChanged =
    criteria.length !== _dp.criteria.length ||
    criteria.some(
      (value: string, index: number) => value !== _dp.criteria[index]
    );
  _dp.criteria = criteria;

  return {
    sourceChanged,
    sortChanged,
    searchChanged,
    criteriaChanged,
  };
}

export function syncViewFromLocation(): void {
  let where = "";
  try {
    where =
      String(window.location.pathname || "") +
      String(window.location.search || "");
  } catch {
    return;
  }
  if (where === locSeen) return;
  locSeen = where;
  const pathname = String(window.location.pathname || "");
  const view = viewFromPath(pathname);
  if (!view) return;
  // A tab link is a path of its own: only the tab changed, and the view is
  // already on screen, so it is a repaint rather than a switch.
  const tab = perfTabFromPath(pathname);
  const tabChanged = tab !== _dp.perfTab;
  _dp.perfTab = tab;
  const studioTab = studioTabFromPath(pathname);
  const studioTabChanged = studioTab !== _dp.studioTab;
  _dp.studioTab = studioTab;
  const tagTab = tagTabFromPath(pathname);
  const tagTabChanged = tagTab !== _dp.tagTab;
  _dp.tagTab = tagTab;
  _dp.perfEndpoint = endpointFromSearch(String(window.location.search || ""));
  _dp.studioEndpoint = endpointFromSearch(String(window.location.search || ""));
  _dp.tagEndpoint = endpointFromSearch(String(window.location.search || ""));
  const search = String(window.location.search || "");
  const filters = applyAddressFilters(view, search);
  // The performers view's mode and sort are page layers of their own.
  let performerChanged = false;
  if (view === "performers") {
    const mode =
      performerSourceFromSearch(String(window.location.search || "")) ??
      DEFAULT_PERFORMER_SOURCE;
    const performerSort = performerSortFromSearch(
      String(window.location.search || "")
    );
    const key = performerSort?.key ?? "";
    const dir = performerSort?.dir ?? defaultPerformerDir(key);
    performerChanged =
      mode !== _dp.perfSource ||
      key !== _dp.perfSort ||
      dir !== _dp.perfSortDir;
    _dp.perfSource = mode;
    _dp.perfSort = key;
    _dp.perfSortDir = dir;
  }
  _dp.perfId = performerIdFromPath(pathname);
  _dp.studioId = studioIdFromPath(pathname);
  _dp.tagId = tagIdFromPath(pathname);
  // The address may name another page of the same list (back/forward, an
  // edited link): that is a new window, not a repaint.
  const page = PAGE_VIEWS.has(view)
    ? (pageFromSearch(String(window.location.search || "")) ?? 1)
    : 1;
  const pageChanged = page !== _dp.page;
  if (_dp.view === view) {
    if (pageChanged) _dp.page = page;
    // A windowed list has to read the page it moved to; a local slice does
    // not — the view draws the page the state now names.
    if (
      filters.sourceChanged ||
      filters.sortChanged ||
      filters.searchChanged ||
      filters.criteriaChanged ||
      performerChanged ||
      (pageChanged && PAGED_VIEWS.has(view))
    ) {
      // An entity page keeps its datasets: switching its tab re-applies the
      // address's own `endpoint`, and clearing the subscription dataset here blanked the page
      // (its header reads it) on every tab switch on a source-only performer.
      reloadViewDataForFilter();
    }
    if (
      tabChanged ||
      studioTabChanged ||
      tagTabChanged ||
      filters.sortChanged ||
      filters.searchChanged ||
      filters.criteriaChanged ||
      performerChanged ||
      pageChanged ||
      filters.sourceChanged
    ) {
      notifyPage();
    }
    return;
  }
  _dp.view = view;
  if ((MODE_VIEWS as readonly string[]).includes(view)) _dp.scenesMode = view;
  _dp.page = page;
  ensureViewData(view, false);
  notifyPage();
}

export interface PageRouteProps {
  location?: { pathname?: string; search?: string };
  history?: PageHistory;
}

export function Page(props: PageRouteProps = {}): unknown {
  usePageVersion();
  const [started] = React.useState(() => {
    beginPage(
      props.location?.pathname ?? String(window.location.pathname || "")
    );
    return true;
  });
  void started;

  // The route shell hands in the host router. It is the only writer of the
  // address; the page follows its location instead of polling the window.
  const locationPath = props.location?.pathname;
  const locationSearch = props.location?.search;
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

  React.useEffect(() => {
    if (locationPath === undefined) return;
    const view = viewFromPath(locationPath);
    const id = performerIdFromPath(locationPath);
    _dp.perfEndpoint = endpointFromSearch(String(locationSearch || ""));
    const samePerformer =
      (id || null) === (_dp.perfId || null) ||
      !!(
        id &&
        (_dp.perfGroup as { performer?: { stashId?: string } } | null)
          ?.performer?.stashId === id
      );
    _dp.perfId = id;
    // A tab link changes only the last path segment; the view stays put.
    const tab = perfTabFromPath(locationPath);
    const tabChanged = tab !== _dp.perfTab;
    _dp.perfTab = tab;
    // The studio page keeps its own id, source and tab, the same way.
    const studioId = studioIdFromPath(locationPath);
    const sameStudio = (studioId || null) === (_dp.studioId || null);
    _dp.studioId = studioId;
    _dp.studioEndpoint = endpointFromSearch(String(locationSearch || ""));
    const studioTab = studioTabFromPath(locationPath);
    const studioTabChanged = studioTab !== _dp.studioTab;
    _dp.studioTab = studioTab;
    // The tag page keeps its own id, source and tab in the same way.
    const tagId = tagIdFromPath(locationPath);
    const sameTag = (tagId || null) === (_dp.tagId || null);
    _dp.tagId = tagId;
    _dp.tagEndpoint = endpointFromSearch(String(locationSearch || ""));
    const tagTab = tagTabFromPath(locationPath);
    const tagTabChanged = tagTab !== _dp.tagTab;
    _dp.tagTab = tagTab;
    if (!view) return;
    const filters = applyAddressFilters(view, String(locationSearch || ""));
    let performerChanged = false;
    if (view === "performers") {
      const mode =
        performerSourceFromSearch(String(locationSearch || "")) ??
        DEFAULT_PERFORMER_SOURCE;
      const performerSort = performerSortFromSearch(
        String(locationSearch || "")
      );
      const key = performerSort?.key ?? "";
      const dir = performerSort?.dir ?? defaultPerformerDir(key);
      performerChanged =
        mode !== _dp.perfSource ||
        key !== _dp.perfSort ||
        dir !== _dp.perfSortDir;
      _dp.perfSource = mode;
      _dp.perfSort = key;
      _dp.perfSortDir = dir;
    }
    // A list address may name another page (back/forward, an edited link).
    const page = PAGE_VIEWS.has(view)
      ? (pageFromSearch(String(locationSearch || "")) ?? 1)
      : 1;
    const pageChanged = page !== _dp.page;
    if (view === _dp.view && samePerformer && sameStudio && sameTag) {
      if (pageChanged) _dp.page = page;
      if (
        filters.sourceChanged ||
        filters.sortChanged ||
        filters.searchChanged ||
        // The performers list is ordered and paged by the store: a new mode,
        // sort or filter is a new read, not a repaint.
        performerChanged ||
        // The filter dialog's criteria are a read as well: the store applies
        // them, so a back step or an edited link re-reads the list.
        filters.criteriaChanged ||
        (pageChanged && PAGED_VIEWS.has(view))
      ) {
        // An entity page keeps its datasets: switching its tab re-applies the
        // address's own `endpoint`, and clearing the subscription dataset here blanked the
        // page (its header reads it) on every tab switch on a source-only
        // performer.
        reloadViewDataForFilter();
      }
      if (
        tabChanged ||
        studioTabChanged ||
        tagTabChanged ||
        filters.sourceChanged ||
        filters.sortChanged ||
        filters.searchChanged ||
        performerChanged ||
        filters.criteriaChanged ||
        pageChanged
      ) {
        notifyPage();
      }
      return;
    }
    _dp.view = view;
    _dp.page = page;
    if (view === "perfFilter" && id) {
      const current = _dp.perfGroup as {
        performer?: { stashId?: string };
      } | null;
      if (current?.performer?.stashId !== id) _dp.perfGroup = null;
    }
    ensureViewData(view, false);
    notifyPage();
  }, [locationPath, locationSearch]);

  // Older Stash builds may not expose the router hooks; fall back to watching
  // the window, which is what this page did before.
  React.useEffect(() => {
    if (props.location) return;
    const id = setInterval(syncViewFromLocation, 1000);
    return () => clearInterval(id);
  }, [props.location]);

  React.useLayoutEffect(() => {
    // Measured after mount, so the sticky offset uses a laid-out Stash header.
    syncStickyEnv();
    applyCardSize();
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
      data-csize={String(_dp.csize)}
      ref={(element: HTMLDivElement | null) => {
        _dp.refs.page = element;
      }}
    >
      <PageHead />
      <ViewHost />
    </div>
  );
}

/**
 * The card-size tier is also read by the performer modal, which lives on
 * `document.body`, outside the page's scope.
 */
function applyCardSize(): void {
  for (const node of document.querySelectorAll(".sdl-dp-modal-scenes")) {
    node.setAttribute("data-csize", String(_dp.csize));
  }
}
