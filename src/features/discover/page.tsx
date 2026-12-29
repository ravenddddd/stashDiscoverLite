/**
 * The Discover page's React shell.
 *
 * The page root, the header and the tabs are React; the content area is still
 * handed to the view renderers one at a time, so this file is the seam the
 * migration moves through. The page store's slices are zustand state: the
 * shell and each view subscribe to the fields they draw.
 *
 * The actions themselves live in `actions.ts`; this file renders and follows
 * the address, and re-exports the action surface for the views and tests.
 */
import { t } from "@/lib/i18n";
import { Button, faCog, faSatelliteDish, Icon } from "@/native/stash";
import { React } from "@/ui/react";
import { appUrl } from "@/lib/url";
import { DISCOVER_PATH } from "@/constants";

import { syncStickyEnv } from "./sticky";
import {
  ensureData,
  refreshDatasets,
  syncIfDue,
  viewDataKeys,
} from "./page-data";
import {
  pageRefs,
  setPageDataset,
  setPageNavigation,
  usePageStore,
} from "@/features/core/state";
import { useDecisionRepaint } from "@/stores/decision-repaint";
import { SourcePicker } from "./source-picker";
import { useLocale } from "@/ui/hooks/use-locale";
import { errText } from "@/lib/failure-text";
import { StatePanel } from "@/ui/scene-list/state-panel";
import { Tabs } from "@/ui/controls/tabs";
import {
  DEFAULT_SCENE_MODE,
  MODE_VIEWS,
  sceneModeEnabled,
} from "@/features/scenes/modes";
import {
  pluginSettingsSnapshot,
  readPluginSettings,
} from "@/config/plugin-settings";
import {
  applyAddress,
  entityPathWithoutId,
  PAGED_VIEWS,
  parseAddress,
  VIEWS,
  viewHref,
} from "./address";
import {
  replaceAddress,
  setPageRouter,
  type PageHistory,
} from "./address/write";
import {
  ensureViewData,
  reloadForSourceChange,
  reloadViewDataForFilter,
  setSourceEndpoint,
  switchView,
} from "./actions";
import { SceneFeedView } from "@/features/scenes/view";
import { OverviewView } from "@/features/overview/view";
import { PerformerFilterView } from "@/features/entities/performer";
import { StudioFilterView } from "@/features/entities/studio";
import { TagFilterView } from "@/features/entities/tag";
import { PerformersView } from "@/features/performers/view";
import { DownloadsView } from "@/features/downloads/page";
import { SettingsView } from "@/features/settings/page";

// The page's public actions; the implementations live in `actions.ts` so this
// file stays the render shell and the address follower.
export {
  applySceneFilter,
  entityNotFound,
  openEntitySource,
  reshufflePerformerSort,
  seedEntityCriteria,
  setIncludeUpcoming,
  setPage,
  setPerformerFilter,
  setPerformerMode,
  setPerformerSort,
  setSceneState,
  setSearch,
  setSearchBy,
  setSort,
  setSourceEndpoint,
  submitSearch,
  switchPerfTab,
  switchStudioTab,
  switchTagTab,
  switchView,
} from "./actions";

function PageHead(): unknown {
  const sourceEndpoint = usePageStore(
    (state) => state.navigation.sourceEndpoint
  );
  // The source pick re-reads the page: drop what the old source answered and
  // start the datasets again.
  const reloadForSource = reloadForSourceChange;

  // The head's picker is the browser's; an address that names a source is a
  // page layer above it, so a pick here has to drop the address's value
  // first or it would be shadowed by it.
  const pickSource = () => {
    if (sourceEndpoint !== null) setSourceEndpoint(null);
    else reloadForSource();
  };

  return (
    <div className="sdl-dp-head">
      <h2 className="sdl-dp-title">
        <Icon icon={faSatelliteDish} />
        <span>{t("sdl.general.discover")}</span>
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
  const view = usePageStore((state) => state.navigation.view);
  // The three lists are one tab; whichever mode is on screen keeps it active.
  const active = (MODE_VIEWS as readonly string[]).includes(view)
    ? "scenes"
    : view;
  return (
    <Tabs
      className="sdl-dp-tabs"
      active={active}
      onSelect={switchView}
      // A real address per tab: middle click and "open in a new tab" land on
      // the view, and the scenes tab opens the mode it last showed.
      hrefFor={viewHref}
      entries={[
        ...VIEWS.map((entry) => ({
          id: entry.id,
          label: t(entry.label),
          icon: entry.icon,
        })),
        { id: "settings", label: t("sdl.discover.tab.settings"), icon: faCog },
      ]}
    />
  );
}

/** A missing stash-box is one whole-page notice, not one per module. */
function NoBoxNotice(): unknown {
  const error = usePageStore((state) => state.datasets.subscribed?.error);
  return (
    <StatePanel
      kind="error"
      message={errText(error)}
      retry={() => {
        setPageDataset("subscribed", { error: undefined });
        ensureData(viewDataKeys(usePageStore.getState().navigation.view), true);
      }}
    >
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          window.open(appUrl("/settings"), "_blank", "noopener,noreferrer");
        }}
      >
        {t("sdl.general.openSettings")}
      </Button>
    </StatePanel>
  );
}

/**
 * The views that are components. This file renders the one the current view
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
  const view = usePageStore((state) => state.navigation.view);
  const hasSubscribedData = usePageStore((state) =>
    Boolean(state.datasets.subscribed?.data)
  );
  const subscribedNoBox = usePageStore(
    (state) =>
      (state.datasets.subscribed?.error as { sdlKind?: string } | undefined)
        ?.sdlKind === "no-box"
  );
  const Component = VIEW_COMPONENTS[view] || OverviewView;
  const noBox =
    view !== "settings" &&
    view !== "downloads" &&
    !hasSubscribedData &&
    subscribedNoBox;
  return (
    <div
      className="sdl-dp-content"
      ref={(element: HTMLDivElement | null) => {
        pageRefs.content = element;
      }}
    >
      {noBox ? <NoBoxNotice /> : <Component view={view} />}
    </div>
  );
}

/** The last location the page looked at, so the poller can tell it changed. */
let locSeen: string | null = null;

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
    setPageNavigation({
      view: address.view,
      ...(address.mode ? { scenesMode: address.mode } : {}),
    });
    // An entity path without an id shows the overview; leave the location
    // unseen so the follower rewrites it to the page's root (a host router
    // does that on mount, the poll on its next tick).
    locSeen = entityPathWithoutId(pathname) ? null : pathname + search;
  } catch {
    /* no location: the default view */
  }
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
  // `/performer` with no id (or an id that does not decode) opens nothing:
  // the page shows the overview and the address becomes the page's root, so a
  // reload or a shared link does not land on the empty path again.
  if (entityPathWithoutId(pathname)) {
    // The card that painted the previous entity is not this page's.
    setPageNavigation({ performerGroup: null });
    replaceAddress(DISCOVER_PATH);
  }
  const sameEntity =
    changes.samePerformer && changes.sameStudio && changes.sameTag;
  if (!changes.viewChanged && sameEntity) {
    if (
      changes.sourceChanged ||
      changes.sortChanged ||
      changes.searchChanged ||
      changes.searchByChanged ||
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
    return;
  }
  setPageNavigation({
    view: address.view,
    ...(address.mode ? { scenesMode: address.mode } : {}),
    ...(changes.resetPerformerGroup ? { performerGroup: null } : {}),
  });
  ensureViewData(address.view);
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

interface PageRouteProps {
  location?: { pathname?: string; search?: string };
  history?: PageHistory;
}

export function Page(props: PageRouteProps = {}): unknown {
  // The shell draws the plugin's own text; a language chosen for the plugin
  // alone does not re-render Stash's tree, so the shell follows the locale
  // revision too.
  useLocale();
  const [, forceResize] = React.useState(0);
  // The address the page opened on is applied once, before the first paint;
  // a later location is the follower's job (`useAddressSync`).
  const started = React.useRef(false);
  if (!started.current) {
    started.current = true;
    startFromAddress(
      props.location?.pathname ?? String(window.location.pathname || ""),
      props.location?.search ?? String(window.location.search || "")
    );
  }

  // The route shell hands in the host router. It is the only writer of the
  // address; the page follows its location instead of polling the window.
  React.useEffect(() => {
    setPageRouter(props.history ?? null);
    return () => setPageRouter(null);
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
    //
    // The entry waits for the settings: a bookmark can name a list the reader
    // switched off, and before the first read the switches look on (the
    // registry's defaults). The read was started by the plugin install; a
    // failed one means the defaults answer it.
    let live = true;
    const enter = () => {
      if (!live) return;
      const view = usePageStore.getState().navigation.view;
      if (!sceneModeEnabled(view)) {
        switchView(DEFAULT_SCENE_MODE);
        return;
      }
      ensureViewData(view);
    };
    const settingsReady = pluginSettingsSnapshot()
      ? Promise.resolve()
      : readPluginSettings().catch(() => undefined);
    void settingsReady.then(enter);
    // The subscription feed is the `Sync` task's, and it is only asked for
    // when it is due; the two source lists refresh on the configured interval
    // when they are read, so opening the page forces nothing.
    // A Sync just ran: the rows on screen are stale but still worth reading.
    // They stay until the re-read lands, and the status line says so.
    void syncIfDue().then((ran) => {
      if (!ran || !pageRefs.content?.isConnected) return;
      refreshDatasets(viewDataKeys(usePageStore.getState().navigation.view));
    });
    return () => {
      live = false;
    };
  }, []);

  // A decision changed: keep the rows on screen and refresh the current
  // view's datasets behind them. The subscription is mounted with the shell,
  // so the injected tab on a native page does not trigger these reads.
  React.useEffect(() => {
    return useDecisionRepaint.subscribe(() => {
      const { navigation, datasets } = usePageStore.getState();
      const current = viewDataKeys(navigation.view);
      if (navigation.view === "search" && datasets.search?.data) {
        current.push("search");
      }
      const loaded = current.filter((key) => datasets[key]?.data);
      const missing = current.filter((key) => !datasets[key]?.data);
      if (loaded.length) refreshDatasets(loaded);
      if (missing.length) ensureData(missing);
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
        if (
          pageRefs.content?.isConnected &&
          usePageStore.getState().navigation.view === "overview"
        ) {
          forceResize((count) => count + 1);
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
        pageRefs.page = element;
      }}
    >
      <PageHead />
      <ViewHost />
    </div>
  );
}
