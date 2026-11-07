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
import { Icon, faSatelliteDish } from "@/native/stash";
import { getReactDOM, React } from "@/ui/react";
import { appUrl, brandNameWith, syncStickyEnv } from "./bridge";
import { sweepOrphanCaches } from "./data/cache";
import { ensureData, doRefresh, viewDataKeys } from "./page-data";
import {
  dpPrefs,
  notifyPage,
  pageState as _dp,
  pageVersion,
  subscribePage,
  toNum,
} from "./state";
import { applyBadgePrefs } from "./ui/badges";
import { errText } from "./ui/status";
import { StaticMarkup } from "./ui/raw";
import { icons as I, relTime } from "./ui/dom";
import { EXTRA_VIEWS, VIEWS } from "./views/nav";
import { DrillView } from "./views/drill";
import { FollowView } from "./views/follow";
import { IgnoredView } from "./views/ignored";
import { OverviewView } from "./views/overview";
import {
  PerfFilterView,
  PerfModal,
  type PerfModalPayload,
  StudioFilterView,
} from "./views/perf-panel";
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

/** The meta chips: how many new scenes, how many are linked, which source. */
function Chips(): unknown {
  const data = _dp.d.latest as
    | {
        latest?: unknown[];
        preview?: unknown[];
        linkedCount?: number;
        source: { endpoint: string; name?: string };
      }
    | null
    | undefined;
  if (!data) return null;
  const scenes = (data.latest || []).length + (data.preview || []).length;
  return (
    <span className="sdr-dp-chips">
      <span className="sdr-dp-chip">
        <b>{scenes}</b> {t("dp.shell.chipNewScenes")}
      </span>
      <span className="sdr-dp-chip">
        <b>{data.linkedCount || 0}</b> {t("dp.shell.chipLinked")}
      </span>
      <span className="sdr-dp-chip">
        {t("dp.shell.chipSource")}{" "}
        <b>{brandNameWith(data.source.endpoint, data.source.name)}</b>
      </span>
    </span>
  );
}

function PageHead(): unknown {
  const narrow = useNarrow();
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
    : relTime(_dp.fetchedAt);
  // The spinning class lands on the SVG itself (the stylesheet targets
  // `svg.spinning`), so it has to be part of the icon's markup.
  const refreshIcon = I.refresh.replace(
    "<svg ",
    `<svg class="${_dp.refreshing ? "spinning" : ""}" `
  );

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
      <Chips />
      <span
        className="sdr-dp-updated"
        aria-busy={_dp.refreshing ? "true" : "false"}
        onClick={narrow ? refresh : undefined}
      >
        {updated}
      </span>
      <button
        type="button"
        className="sdr-dp-refresh"
        aria-label={t("dp.shell.refreshAria")}
        disabled={_dp.refreshing}
        onClick={refresh}
      >
        <StaticMarkup html={refreshIcon} />
        <span>{t("dp.shell.refresh")}</span>
      </button>
    </div>
  );
}

function PageTabs(): unknown {
  const view = _dp.view;
  return (
    <div className="sdr-dp-tabs">
      {VIEWS.map((entry) => (
        <button
          key={entry.id}
          type="button"
          className={`sdr-dp-tab${view === entry.id ? " on" : ""}`}
          data-view={entry.id}
          onClick={() => {
            switchView(entry.id);
          }}
        >
          <StaticMarkup html={entry.icon} />
          <span>{t(entry.label)}</span>
        </button>
      ))}
      <button
        type="button"
        className={`sdr-dp-tab set${view === "settings" ? " on" : ""}`}
        data-view="settings"
        onClick={() => {
          switchView("settings");
        }}
      >
        <StaticMarkup html={I.settings} />
        <span>{t("dp.shell.settings")}</span>
      </button>
    </div>
  );
}

/**
 * The views that are components. A converted view renders as a normal React
 * child; the rest still paint through `paintView` into a container of their
 * own, so React never has to clear nodes another renderer made.
 */
const VIEW_COMPONENTS: Record<string, (props: { view: string }) => unknown> = {
  overview: OverviewView,
  latest: DrillView,
  preview: DrillView,
  trending: DrillView,
  studios: DrillView,
  performers: PerformersView,
  follow: FollowView,
  perfFilter: PerfFilterView,
  studioFilter: StudioFilterView,
  settings: SettingsView,
  ignored: IgnoredView,
};

/** A missing stash-box is one whole-page notice, not one per module. */
function NoBoxNotice(): unknown {
  return (
    <div className="sdr-dp-state">
      {errText(_dp.err.latest)}
      <div className="sdr-dp-state-acts">
        <button
          type="button"
          className="sdr-dp-retry"
          onClick={() => {
            _dp.err.latest = null;
            ensureData(viewDataKeys(_dp.view), true);
          }}
        >
          {t("dp.state.retry")}
        </button>
        <button
          type="button"
          className="sdr-dp-retry ghost"
          onClick={() => {
            window.open(appUrl("/settings"), "_blank", "noopener,noreferrer");
          }}
        >
          {t("dp.state.openSettings")}
        </button>
      </div>
    </div>
  );
}

/** The converted view, between the page chrome and its content. */
function ViewHost(): unknown {
  const view = _dp.view;
  const Component = VIEW_COMPONENTS[view] || OverviewView;
  const noBox =
    view !== "settings" &&
    view !== "ignored" &&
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

/**
 * The floating performer modal, if one is open.
 *
 * It is appended to `document.body`, outside the page's scope: its stylesheet
 * rules and its `data-csize` are its own, and an open modal survives a page
 * repaint.
 */
function PerfModalPortal(): unknown {
  const payload = _dp.perfModal as PerfModalPayload | null;
  if (!payload) return null;
  const modal = <PerfModal payload={payload} />;
  const dom = getReactDOM();
  return dom?.createPortal?.(modal, document.body) ?? modal;
}

// ─── Page start and navigation ────────────────────────────────────────────

/** URL ?view=xxx is read on first mount (a nav badge links to follow). */
let locSearchSeen: string | null = null;

function viewFromSearch(search: string): string | null {
  const match = /[?&]view=([a-z]+)/i.exec(search);
  const view = match && String(match[1]).toLowerCase();
  if (!view) return null;
  return EXTRA_VIEWS[view] || VIEWS.some((entry) => entry.id === view)
    ? view
    : null;
}

/**
 * One-time page start, before the first render: persisted preferences back
 * into the state, the URL's view, and the cache sweep.
 */
function beginPage(): void {
  sweepOrphanCaches();
  try {
    const search = String(window.location.search || "");
    const view = viewFromSearch(search);
    if (view) _dp.view = view;
    locSearchSeen = search;
  } catch {
    /* no location: the default view */
  }
  const prefs = dpPrefs();
  if (prefs.sort) _dp.sort = String(prefs.sort);
  const size = toNum(prefs.csize, 1);
  _dp.csize = size >= 0 && size <= 2 ? size : 1;
}

export function switchView(view: string): void {
  _dp.view = view;
  _dp.page = 1;
  ensureData(viewDataKeys(view));
  notifyPage();
  try {
    if (_dp.refs.content?.closest(".sdr-dp-page")) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  } catch {
    /* the browser declined the scroll; the view still switched */
  }
}

/**
 * React Router changes only the search string when a nav badge links to
 * `?view=follow`, so the page is not remounted; the entry polls this.
 */
export function syncViewFromLocation(): void {
  let search = "";
  try {
    search = String(window.location.search || "");
  } catch {
    return;
  }
  if (search === locSearchSeen) return;
  locSearchSeen = search;
  const view = viewFromSearch(search);
  if (!view || _dp.view === view) return;
  _dp.view = view;
  _dp.page = 1;
  ensureData(viewDataKeys(view));
  notifyPage();
}

export function Page(): unknown {
  usePageVersion();
  const [started] = React.useState(() => {
    beginPage();
    return true;
  });
  void started;

  React.useLayoutEffect(() => {
    // Measured after mount, so the sticky offset uses a laid-out Stash header.
    syncStickyEnv();
    applyCardSize();
    applyBadgePrefs();
    // A converted view does not go through `paintView`, which is where the
    // other views ask for their data; the first load is started here. A later
    // view switch starts its own (`switchView`).
    ensureData(viewDataKeys(_dp.view));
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
      <PageTabs />
      <ViewHost />
      <PerfModalPortal />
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
