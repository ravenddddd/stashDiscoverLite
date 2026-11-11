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
import { Button, faCog, faRotate, faSatelliteDish, Icon } from "@/native/stash";
import { React } from "@/ui/react";
import { appUrl } from "@/lib/url";
import {
  includeUpcomingFromSearch,
  withUpcomingParam,
} from "@/config/released-preference";
import {
  type SceneStateFilter,
  sceneStateFromSearch,
  withSceneStateParam,
} from "@/config/scene-state";
import { syncStickyEnv } from "@/features/discover/sticky";
import { syncIfDue } from "./data/live";
import { pageFromSearch, withPageParam, withSourceParam } from "@/lib/url";
import { ensureData, doRefresh, viewDataKeys } from "./page-data";
import {
  dpPrefs,
  notifyPage,
  pageState as _dp,
  pageVersion,
  subscribePage,
  toNum,
} from "./state";
import { SourcePicker } from "./ui/source-picker";
import { ReleasedPicker } from "./ui/released-picker";
import { SceneStatePicker } from "./ui/scene-state-picker";
import { StateBox, errText } from "./ui/status";
import { Tabs } from "./ui/tabs";
import { DISCOVER_PATH } from "@/constants";
import { ageText } from "@/lib/age";
import { EXTRA_VIEWS, MODE_VIEWS, VIEWS } from "./views/nav";
import { DrillView } from "./views/drill";
import { OverviewView } from "./views/overview";
import { PerfFilterView } from "./views/perf-panel";
import { StudioFilterView } from "./views/studio-panel";
import { TagFilterView } from "./views/tag-panel";
import { PerformersView } from "./views/performers";
import { SettingsView } from "./views/settings";

/** Re-renders the shell whenever `pageState` changes. */
function usePageVersion(): number {
  return React.useSyncExternalStore(subscribePage, pageVersion, pageVersion);
}

/**
 * Whether the reader is on a phone-width screen (≤480px), where the whole
 * title block is the refresh control.
 */
function useNarrow(): boolean {
  const [narrow, setNarrow] = React.useState(
    () =>
      !window.matchMedia ||
      window.matchMedia("(max-width: 480px)").matches === true
  );
  React.useEffect(() => {
    if (!window.matchMedia) return () => undefined;
    const query = window.matchMedia("(max-width: 480px)");
    const sync = () => {
      setNarrow(query.matches);
    };
    sync();
    query.addEventListener?.("change", sync);
    return () => {
      query.removeEventListener?.("change", sync);
    };
  }, []);
  return narrow;
}

function PageHead(): unknown {
  const narrow = useNarrow();
  // The source pick and the refresh both re-read the page: drop what the old
  // source answered and start the datasets again.
  const reloadForSource = () => {
    _dp.d = {};
    _dp.err = {};
    _dp.fetchedAt = 0;
    // Another source is another list, and its page 1 has nothing in common
    // with the page this one was on.
    _dp.page = 1;
    ensureData(viewDataKeys(_dp.view), true);
    notifyPage();
  };

  // The relative time is the only thing that goes stale without a fetch.
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    const id = setInterval(() => {
      setTick((value) => value + 1);
    }, 60_000);
    return () => {
      clearInterval(id);
    };
  }, []);

  const refresh = () => {
    doRefresh();
  };

  const updated = _dp.refreshing
    ? t("dp.shell.updating")
    : _dp.fetchedAt
      ? t("dp.shell.updated", {
          age: ageText(Date.now() - _dp.fetchedAt),
        })
      : "";

  return (
    <div className="sdr-dp-head">
      <h2
        className="sdr-dp-title"
        role={narrow ? "button" : undefined}
        tabIndex={narrow ? 0 : undefined}
        aria-label={narrow ? t("dp.shell.refreshAria") : undefined}
        onClick={narrow ? refresh : undefined}
        onKeyDown={
          narrow
            ? (event: KeyboardEvent) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  refresh();
                }
              }
            : undefined
        }
      >
        <Icon
          icon={faSatelliteDish}
          className={_dp.refreshing ? "spinning" : undefined}
        />
        <span>{t("dp.shell.title")}</span>
      </h2>
      <PageTabs />
      <span
        className="sdr-dp-updated"
        aria-busy={_dp.refreshing ? "true" : "false"}
        onClick={narrow ? refresh : undefined}
      >
        {updated}
      </span>
      <Button
        variant="secondary"
        className="sdr-dp-refresh"
        aria-label={t("dp.shell.refreshAria")}
        disabled={_dp.refreshing}
        onClick={refresh}
      >
        <Icon
          icon={faRotate}
          className={_dp.refreshing ? "spinning" : undefined}
        />
        <span>{t("dp.shell.refresh")}</span>
      </Button>
      <SourcePicker onChanged={reloadForSource} />
      <ReleasedPicker />
      <SceneStatePicker />
    </div>
  );
}

function PageTabs(): unknown {
  // The three lists are one tab; whichever mode is on screen keeps it active.
  const active = (MODE_VIEWS as readonly string[]).includes(_dp.view)
    ? "films"
    : _dp.view;
  return (
    <Tabs
      className="sdr-dp-tabs"
      active={active}
      onSelect={switchView}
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
      message={errText(_dp.err.latest)}
      retry={() => {
        _dp.err.latest = null;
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
  latest: DrillView,
  newest: DrillView,
  trending: DrillView,
  cached: DrillView,
  performers: PerformersView,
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
    !_dp.d.latest &&
    (_dp.err.latest as { sdrKind?: string } | null)?.sdrKind === "no-box";
  return (
    <div
      className="sdr-dp-content"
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

/** The films tab's URL modes, and the internal views they name. */
const FILM_MODES: Record<string, string> = {
  recent: "latest",
  newest: "newest",
  trending: "trending",
  cached: "cached",
};

/** `?mode=recent|newest|trending` -> the internal view; default recent. */
function modeFromSearch(search: string): string {
  const match = /[?&]mode=([a-z]+)/i.exec(search || "");
  const mode = match ? String(match[1]).toLowerCase() : "";
  return FILM_MODES[mode] || "latest";
}

/** The internal view as the address names it. */
function modeParam(view: string): string {
  if (view === "latest") return "recent";
  if (view === "trending") return "trending";
  if (view === "cached") return "cached";
  return "newest";
}

/** `/plugins/stashDiscoverLite/films` -> a films mode; the root -> `overview`. */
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
  // The films tab names its mode in the query (`?mode=…`); there is no
  // second address for the lists, and an old one is just unknown now.
  if (candidate === "films") {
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
export const PERF_TABS = ["recent", "scenes"] as const;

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
const PAGED_VIEWS = new Set(["latest", "newest", "trending"]);

/**
 * The views whose address carries the list's page (`?p=`).
 *
 * Every list has one, however it pages: the drill views read a window from
 * the store, and the entity pages slice a list they already hold. The number
 * lives in one place so the shell can write it back without erasing it, and
 * so a reload or a link opens the page the reader was on.
 */
const ENTITY_VIEWS = new Set(["perfFilter", "studioFilter", "tagFilter"]);

const PAGE_VIEWS = new Set([...PAGED_VIEWS, ...ENTITY_VIEWS]);

/** The address a view is shown at, the page and the filters included. */
export function pathForView(view: string): string {
  const base = withSceneStateParam(
    withUpcomingParam(viewPath(view), _dp.includeUpcoming),
    _dp.sceneState
  );
  // The page-layer source belongs to the windowed views, which choose it on
  // the page; an entity page names the source its card came from through
  // `endpoint` in `viewPath`, so the two never mix. The page is every list's.
  let target = base;
  if (PAGED_VIEWS.has(view)) {
    target = withSourceParam(target, _dp.sourceEndpoint);
  }
  if (PAGE_VIEWS.has(view)) target = withPageParam(target, _dp.page);
  return target;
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
  if (view === "films") {
    return `${DISCOVER_PATH}/films?mode=${modeParam(_dp.filmsMode || "latest")}`;
  }
  if ((MODE_VIEWS as readonly string[]).includes(view)) {
    return `${DISCOVER_PATH}/films?mode=${modeParam(view)}`;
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
 * tabs — is a different list, so the lower layers answer again. When a layer
 * was actually carried off, the cached rows were read with it and have to be
 * re-read; without one there is nothing to drop and nothing to reload.
 */
function dropPageFilters(): boolean {
  if (
    _dp.includeUpcoming === null &&
    _dp.sceneState === null &&
    _dp.sourceEndpoint === null
  ) {
    return false;
  }
  _dp.includeUpcoming = null;
  _dp.sceneState = null;
  _dp.sourceEndpoint = null;
  reloadViewData();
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
    _dp.includeUpcoming = includeUpcomingFromSearch(
      String(window.location.search || "")
    );
    _dp.sceneState = sceneStateFromSearch(String(window.location.search || ""));
    _dp.view = viewFromPath(pathname || "") ?? "overview";
    if ((MODE_VIEWS as readonly string[]).includes(_dp.view)) {
      _dp.filmsMode = _dp.view;
    }
    // A list address may name the page it opens on (`?p=3`); the first read
    // asks for that window, so nothing has to be applied afterwards.
    _dp.page = PAGE_VIEWS.has(_dp.view)
      ? (pageFromSearch(String(window.location.search || "")) ?? 1)
      : 1;
    locSeen =
      String(window.location.pathname || "") +
      String(window.location.search || "");
  } catch {
    /* no location: the default view */
  }
  const prefs = dpPrefs();
  if (prefs.sort) _dp.sort = String(prefs.sort);
  const size = toNum(prefs.csize, 1);
  _dp.csize = size >= 0 && size <= 2 ? size : 1;
}

/** The host router's history, handed in by the route shell. */
interface PageHistory {
  push(path: string): void;
  replace?(path: string): void;
}
let router: PageHistory | null = null;

export function switchView(view: string): void {
  // The films tab opens the mode it last showed; its three modes are the
  // views the rest of the page (data, pager, address) already knows.
  if (view === "films") view = _dp.filmsMode || "latest";
  if ((MODE_VIEWS as readonly string[]).includes(view)) {
    _dp.filmsMode = view;
  }
  const changed = _dp.view !== view;
  _dp.view = view;
  _dp.page = 1;
  // The toolbars' filters belong to the list they were pressed in. Carrying
  // one to another view would make the session pick — or the default behind
  // it — look ignored, so a view change starts from the lower layers. A view
  // re-selected in place keeps what it has.
  const dropped = changed ? dropPageFilters() : false;
  // A carried filter also means the cached rows were read with it; the drop
  // re-reads them (`reloadViewData`), so only the other path asks for data.
  if (!dropped) ensureData(viewDataKeys(view));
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
    if (_dp.refs.content?.closest(".sdr-dp-page")) {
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
  replaceAddress(pathForView(_dp.view));
  reloadViewData();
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
 * Changes the page layer of the released filter and re-reads the view.
 *
 * `null` drops the address's parameter, so the session pick or the setting
 * answers again (the head button uses that: a session choice must not be
 * shadowed by a parameter left on the page). Views whose address carries no
 * filter (overview, settings) keep it on screen and only re-read.
 */
export function setIncludeUpcoming(includeUpcoming: boolean | null): void {
  _dp.includeUpcoming = includeUpcoming;
  // A different window is a different list: page 1 of it, not page 4.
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
  _dp.page = 1;
  if (routableView(_dp.view) || ENTITY_VIEWS.has(_dp.view)) {
    replaceAddress(pathForView(_dp.view));
  }
  reloadViewDataForFilter();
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
  const path = `${DISCOVER_PATH}/${kind}/${encodeURIComponent(boxId)}?endpoint=${encodeURIComponent(endpoint)}`;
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
  _dp.fetchedAt = 0;
  ensureData(viewDataKeys(_dp.view), true);
}

/**
 * Re-read what a page-layer filter changed.
 *
 * The drill views carry the filter in their dataset read, so the cached rows
 * are stale and have to go. An entity page does not: its works reader keys on
 * the filter itself (`useEntityWorks`), while the only dataset it wants —
 * `latest` for the subscription cutoff, and for a deep link's group — does not
 * depend on it. Clearing the datasets there would blank the whole page (its
 * header needs `latest`) for no gain.
 */
function reloadViewDataForFilter(): void {
  if (!ENTITY_VIEWS.has(_dp.view)) reloadViewData();
}

/**
 * React Router changes only the search string when a nav badge links to a
 * view, so the page is not remounted; the entry polls this.
 */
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
  const sourceEndpoint = endpointFromSearch(
    String(window.location.search || "")
  );
  const sourceChanged = sourceEndpoint !== _dp.sourceEndpoint;
  _dp.sourceEndpoint = sourceEndpoint;
  const upcoming = includeUpcomingFromSearch(
    String(window.location.search || "")
  );
  const upcomingChanged = upcoming !== _dp.includeUpcoming;
  _dp.includeUpcoming = upcoming;
  const sceneState = sceneStateFromSearch(String(window.location.search || ""));
  const sceneStateChanged = sceneState !== _dp.sceneState;
  _dp.sceneState = sceneState;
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
      upcomingChanged ||
      sceneStateChanged ||
      sourceChanged ||
      (pageChanged && PAGED_VIEWS.has(view))
    ) {
      reloadViewData();
    }
    if (
      tabChanged ||
      studioTabChanged ||
      tagTabChanged ||
      upcomingChanged ||
      sceneStateChanged ||
      pageChanged ||
      sourceChanged
    ) {
      notifyPage();
    }
    return;
  }
  _dp.view = view;
  if ((MODE_VIEWS as readonly string[]).includes(view)) _dp.filmsMode = view;
  _dp.page = page;
  ensureData(viewDataKeys(view));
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
    // The page-layer filters, in the search string.
    const upcoming = includeUpcomingFromSearch(String(locationSearch || ""));
    const upcomingChanged = upcoming !== _dp.includeUpcoming;
    _dp.includeUpcoming = upcoming;
    const sceneState = sceneStateFromSearch(String(locationSearch || ""));
    const sceneStateChanged = sceneState !== _dp.sceneState;
    _dp.sceneState = sceneState;
    if (!view) return;
    // A list address may name another page (back/forward, an edited link).
    const page = PAGE_VIEWS.has(view)
      ? (pageFromSearch(String(locationSearch || "")) ?? 1)
      : 1;
    const pageChanged = page !== _dp.page;
    if (view === _dp.view && samePerformer && sameStudio && sameTag) {
      if (pageChanged) _dp.page = page;
      if (
        upcomingChanged ||
        sceneStateChanged ||
        (pageChanged && PAGED_VIEWS.has(view))
      ) {
        reloadViewData();
      }
      if (
        tabChanged ||
        studioTabChanged ||
        tagTabChanged ||
        upcomingChanged ||
        sceneStateChanged ||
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
    ensureData(viewDataKeys(view));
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
    ensureData(viewDataKeys(_dp.view));
    // The subscription feed is the `Sync` task's, and it is only asked for
    // when it is due; the two source lists refresh on their own 12-hour TTL
    // when they are read, so opening the page forces nothing (doc/todo.md
    // #24 — the refresh button's own meaning is still open).
    void syncIfDue().then((ran) => {
      if (!ran || !_dp.refs.content?.isConnected) return;
      _dp.d = {};
      _dp.err = {};
      _dp.fetchedAt = 0;
      ensureData(viewDataKeys(_dp.view));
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
      className="sdr-dp-page"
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
  for (const node of document.querySelectorAll(".sdr-dp-modal-scenes")) {
    node.setAttribute("data-csize", String(_dp.csize));
  }
}
