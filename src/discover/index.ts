/**
 * The Discover page's entry: it composes the page from the modules the page
 * was split into, hands the shell its actions, and reacts to the events the
 * main bundle sends.
 *
 * This is a separate script from the main bundle and reaches it through
 * `window.SDR` only. The navigation entry and the route shell belong to the
 * main bundle; this file provides the page component (`SDR.discoverMount` plus
 * the `sdr:discover-ready` event) and everything the page renders.
 */
import { storedLocale, setLocale } from "@/lib/i18n";
import { setChromeSync } from "./selection";
import { applyBadgePrefs } from "./ui/badges";
import { relTime } from "./ui/dom";
import { suiteTheme } from "./theme";
import {
  type Box,
  configureBoxClient,
  type PerformerPage,
  type ScenePage,
} from "./data/box";
import { sweepOrphanCaches } from "./data/cache";
import {
  configureDatasets,
  getDiscoverData,
  getStudioData,
  getTrendingData,
  getTrendingPerformers,
} from "./data/datasets";
import {
  invalidateLocalMemos,
  loadFavoriteStudios as loadFavoriteStudiosFor,
  loadLinkedPerformers as loadLinkedPerformersFor,
  loadOwnedKeys as loadOwnedKeysFor,
} from "./data/source";
import { setPageActions } from "./context";
import type { BoxLike } from "./data/source";
import {
  doRefresh,
  ensureData,
  refreshAll,
  setDataHandlers,
  viewDataKeys,
} from "./page-data";
import {
  mountPage,
  render,
  setUnread,
  switchView,
  syncChrome,
  syncViewFromLocation,
} from "./page-shell";
import { disposeAllReact } from "./render/react-roots";
import { importFavorites } from "./views/follow";
import { openPerfFilter, openPerfModal } from "./views/perf-panel";
import {
  computeUnread,
  emitUnread,
  followList,
  followToggle,
  readIs,
  readMark,
  storePrefs,
} from "./stores";
import {
  dpPrefs,
  migratePreviewPref,
  notifyItems,
  pageState as _dp,
  setPrefsMirror,
} from "./state";

/** The main bundle's surface as this page uses it. */
interface DiscoverBridge {
  version?: string;
  discoverMount?: unknown;
  dp: Record<string, unknown>;
  dpIgnore?: {
    performers(): Record<string, unknown>;
    scenes(): Record<string, unknown>;
    isPerformerIgnored(endpoint: string, stashId: string): boolean;
    remove(kind: string, key: string): { ok: boolean };
    reload(): void;
  };
  pollFollowed?(force: boolean): void;
  layoutCardGrid(): void;
  toast(text: string, options?: Record<string, unknown>): void;
  callGQL(
    query: string,
    variables?: Record<string, unknown>
  ): Promise<Record<string, unknown>>;
  getStashBoxes(): Promise<BoxLike[]>;
  getPluginSettings(): Promise<Record<string, unknown>>;
  recentCutoffDate(days: number): string;
  previewCutoffDate(days: number): string;
  boxRateLimiter: { submit<T>(task: () => Promise<T>): Promise<T> };
  callBoxSceneList(
    box: Box,
    input: Record<string, unknown>,
    timeout: number
  ): Promise<ScenePage | null>;
  callBoxPerformerList(
    box: Box,
    input: Record<string, unknown>,
    timeout: number
  ): Promise<PerformerPage | null>;
  BOX_TIMEOUT_MS?: number;
  SCENE_SAVED_EVENT: string;
}

/** The slice of React this page uses; the real one comes from Stash. */
interface ReactLike {
  useRef<T>(value: T): { current: T };
  useEffect(effect: () => (() => void) | undefined, deps: unknown[]): void;
  createElement(type: string, props: Record<string, unknown>): unknown;
}

/** A follow group as the latest dataset builds it. */
interface FollowGroup {
  performer: { stashId: string | number };
  items: Array<{ endpoint: string; scene: { id: string | number } }>;
}

function runDiscover(): void {
  // This bundle has its own copy of lib/i18n; the main bundle stored the
  // resolved locale for it.
  const savedLocale = storedLocale();
  if (savedLocale) setLocale(savedLocale);

  const maybeSDR = (window as Window & { SDR?: DiscoverBridge }).SDR;
  if (!maybeSDR) {
    console.warn(
      "[SDR] discover.js: window.SDR missing — main plugin JS must load first"
    );
    return;
  }
  const SDR: DiscoverBridge = maybeSDR;
  // The React this page mounts with comes from Stash, never from a bundle.
  const pluginApi = (window as Window & { PluginApi?: { React?: ReactLike } })
    .PluginApi;
  if (!pluginApi?.React) {
    console.warn(
      "[SDR] discover.js: PluginApi/React unavailable on this Stash — page module skipped"
    );
    return;
  }
  const React = pluginApi.React;

  // Theme tokens: sampled from whatever theme Stash is showing, so the page
  // blends into dark, light and custom CSS; Flexoki, when present, uses its
  // exact values. Every self-drawn element lives under .sdr-dp-page; the nav
  // entry and its badge live in MainNavBar and are themed through the same
  // scope. The scene modal is a React-Bootstrap modal whose paper comes from
  // the theme's .modal-* classes, so it only needs tokens for its custom parts.
  const THEME = suiteTheme({
    id: "sdr-dp",
    scope: ".sdr-dp-page, .sdr-nav-item, .sdr-dp-modal, .sdr-scene-modal",
  });

  // The actions a view may take; the functions themselves live in the shell,
  // the data module and the views.
  setPageActions({
    render: () => {
      render();
    },
    paintFollowCounts: () => {
      paintFollowCounts();
    },
    refresh: () => {
      doRefresh();
    },
    switchView: (view) => {
      switchView(view);
    },
    ensureData: (keys) => {
      ensureData(keys);
    },
    ensureViewData: () => {
      ensureData(viewDataKeys(_dp.view));
    },
    openPerfFilter,
    openPerfModal,
    ignoredPerformers: () => {
      try {
        return SDR.dpIgnore ? SDR.dpIgnore.performers() : {};
      } catch {
        return {};
      }
    },
    pollFollows: (force) => {
      SDR.pollFollowed?.(!!force);
    },
    layoutCards: () => {
      SDR.layoutCardGrid();
    },
    applyBadgePrefs,
    isPerformerIgnored: (endpoint, stashId) => {
      try {
        return SDR.dpIgnore
          ? SDR.dpIgnore.isPerformerIgnored(endpoint, stashId)
          : false;
      } catch {
        return false;
      }
    },
    restoreIgnore: (kind, key) => {
      try {
        return !!SDR.dpIgnore?.remove(kind, key).ok;
      } catch {
        return false;
      }
    },
    toast: (text, options) => {
      SDR.toast(text, options);
    },
    // The page asks for one shape per call; the bridge answers with the JSON.
    callGQL: (query, variables) =>
      SDR.callGQL(query, variables) as Promise<never>,
  });

  // Selection repaints the chrome through the shell; the shell owns that.
  setChromeSync(syncChrome);

  // The data orchestration repaints through the same render machine.
  setDataHandlers({ repaint: render });

  // A preference write is mirrored into the server store by the main bundle.
  setPrefsMirror(storePrefs);

  // The box queries live in data/box.ts; they reach the source through this
  // client, which carries the main bundle's rate limiter and list calls.
  const BOX_TIMEOUT = SDR.BOX_TIMEOUT_MS || 25_000;
  configureBoxClient({
    rateLimit: <T>(task: () => Promise<T>) => SDR.boxRateLimiter.submit(task),
    listScenes: (box, input, timeout) =>
      SDR.callBoxSceneList(box, input, timeout),
    listPerformers: (box, input, timeout) =>
      SDR.callBoxPerformerList(box, input, timeout),
    timeoutMs: BOX_TIMEOUT,
  });

  // yml settings (server side) cover the low-frequency items; localStorage
  // preferences (written by the modal) cover the rest. The local queries take
  // the GraphQL client as an argument so the source module stays free of the
  // SDR bridge.
  function loadLinkedPerformers(endpoint: string) {
    return loadLinkedPerformersFor(endpoint, SDR.callGQL);
  }
  function loadOwnedKeys() {
    return loadOwnedKeysFor(SDR.callGQL);
  }
  function loadFavoriteStudios(endpoint: string) {
    return loadFavoriteStudiosFor(endpoint, SDR.callGQL);
  }

  // The dataset entry points live in data/datasets.ts; everything they need
  // from this bundle arrives through one configuration object.
  configureDatasets({
    getStashBoxes: () => SDR.getStashBoxes(),
    getPluginSettings: () => SDR.getPluginSettings(),
    recentCutoffDate: (days: number) => SDR.recentCutoffDate(days),
    previewCutoffDate: (days: number) => SDR.previewCutoffDate(days),
    ignore: () => {
      const ignore = SDR.dpIgnore;
      if (!ignore) return null;
      return {
        scenes: () => ignore.scenes(),
        performers: () => ignore.performers(),
      };
    },
    loadLinked: loadLinkedPerformers,
    loadOwned: loadOwnedKeys,
    loadStudios: loadFavoriteStudios,
  });

  // Console access for verifying the data layer (P2) and the stores (P4/P5).
  SDR.dp = {
    getDiscoverData,
    getTrendingData,
    getStudioData,
    getTrendingPerformers,
    refreshAll,
    invalidateLocalMemos,
    sweepOrphanCaches,
    prefs: dpPrefs,
  };

  // A scene was imported: the local memos are stale (ownedKeys changed), so
  // the cached rows still hold it until the next buildResult filters it out.
  window.addEventListener(SDR.SCENE_SAVED_EVENT, invalidateLocalMemos);

  // An ignore record changed (ignored here, undone, or restored on the
  // management page): rerun the pipeline over the cache. No new box request —
  // the ignored scenes are still in the cache and are pruned on the way out.
  window.addEventListener("sdr:ignore-changed", () => {
    try {
      SDR.dpIgnore?.reload();
    } catch {
      /* the cached copy is still usable */
    }
    _dp.d = {};
    _dp.err = {};
    ensureData(viewDataKeys(_dp.view));
    render();
  });

  // Performer snapshots finished backfilling in the main bundle: repaint only
  // while the ignored manager is on screen. This must not reuse
  // sdr:ignore-changed, which would rerun the whole pipeline as well.
  let ignEnrichTimer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener("sdr:ign-enriched", () => {
    if (_dp.view !== "ignored") return;
    clearTimeout(ignEnrichTimer);
    ignEnrichTimer = setTimeout(() => {
      try {
        render();
      } catch {
        /* the manager keeps what it shows */
      }
    }, 60);
  });

  // The follow view's two unread counters, refreshed in place (2026-11-01):
  // the header's "N followed · N unread" and each group's "N new · N unread".
  // Only used while paging through the scene modal, when render() is not
  // allowed — it would replace the cards the arrows and gestures point at.
  // Text only, no reordering: a fully read group should sink, but moving the
  // DOM mid-paging would change the order under the pager; the next full
  // render lines it up.
  function paintFollowCounts(): void {
    const host = _dp.refs.content;
    if (!host || _dp.view !== "follow") return;
    const data = _dp.d.latest as { actorsWithNew?: FollowGroup[] } | null;
    if (!data) return;
    const byStash: Record<string, FollowGroup> = {};
    for (const group of data.actorsWithNew || []) {
      byStash[String(group.performer.stashId)] = group;
    }
    const groups = host.querySelectorAll(".sdr-dp-fgrp");
    if (!groups.length) return;
    let unreadTotal = 0;
    groups.forEach((node) => {
      const group = byStash[node.getAttribute("data-stash-id") || ""];
      if (!group) return;
      const items = notifyItems(group);
      let unread = 0;
      for (const item of items) {
        if (!readIs(item.endpoint, item.scene.id)) unread++;
      }
      unreadTotal += unread;
      const sub = node.querySelector(".sdr-dp-mini-sub");
      if (!sub) return;
      // All-preview groups have their own line ("N preview only"); keep it.
      if (!items.length && group.items.length) return;
      sub.textContent =
        group.items.length +
        " new · " +
        (unread ? unread + " unread" : "all read");
      if (unread) sub.classList.add("has-unread");
      else sub.classList.remove("has-unread");
    });
    // Every followed performer has a group (one with no new releases still
    // exists), so the group count is the header's "followed" number.
    const count = host.querySelector(".sdr-dp-pcount");
    if (count) {
      count.textContent =
        groups.length + " followed · " + unreadTotal + " unread";
    }
  }

  // The React shell: a ref is mounted once and the vanilla renderer owns the
  // subtree from then on.
  function DiscoverPage(): unknown {
    const ref = React.useRef<HTMLElement | null>(null);
    React.useEffect(() => {
      if (ref.current) mountPage(ref.current);
      return () => {
        disposeAllReact();
        if (ref.current) ref.current.innerHTML = "";
      };
    }, []);
    return React.createElement("div", { ref, className: "sdr-dp-page" });
  }

  // The main bundle's route shell renders this and waits for the event.
  SDR.discoverMount = DiscoverPage;
  try {
    window.dispatchEvent(new CustomEvent("sdr:discover-ready"));
  } catch {
    /* the shell's loading dots simply stay a moment longer */
  }

  // After an import the local memos are stale: rebuild latest/studios (the
  // cache stays; buildResult re-filters with the new ownedKeys) and mark the
  // saved scene read.
  let savedDebounce: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener(SDR.SCENE_SAVED_EVENT, (event) => {
    const detail = (
      event as CustomEvent<{
        item?: { endpoint?: string; scene?: { id: string | number } };
      }>
    ).detail;
    const item = detail?.item;
    if (item?.endpoint && item.scene) readMark(item.endpoint, item.scene.id);
    emitUnread();
    clearTimeout(savedDebounce);
    savedDebounce = setTimeout(() => {
      if (!_dp.refs.content) return;
      _dp.d.latest = null;
      _dp.d.studios = null;
      ensureData(["latest", "studios"]);
    }, 400);
  });

  // Paging to a scene in the modal (arrows, swipe, keyboard — 2026-11-01):
  // mark it read and drop the unread border. The card-click path already does
  // this; this covers "navigated past it". No render(): rebuilding the group
  // would replace the nodes the pager points at, so the headers catch up on
  // the next full render.
  window.addEventListener("sdr:scene-viewed", (event) => {
    const detail = (
      event as CustomEvent<{
        item?: { endpoint?: string; scene?: { id: string | number } };
        el?: HTMLElement;
      }>
    ).detail;
    const item = detail?.item;
    if (!item?.endpoint || !item.scene) return;
    readMark(item.endpoint, item.scene.id);
    const node = detail.el;
    if (node?.classList) {
      node.classList.remove("sdr-card-new");
    }
    emitUnread();
    paintFollowCounts();
  });

  // Console access for the stores (P4.7/P5).
  SDR.dp.followList = followList;
  SDR.dp.followToggle = followToggle;
  SDR.dp.readIs = readIs;
  SDR.dp.readMark = readMark;
  SDR.dp.computeUnread = computeUnread;
  SDR.dp.importFavorites = importFavorites;

  function init(): void {
    console.log("[SDR] discover.js v" + (SDR.version || "?") + " loaded");
    // The old "do not notify about previews" switch became "count previews
    // too"; the defaults mean only an explicit opt-in needs migrating.
    migratePreviewPref();
    THEME.start();
    // The follow tab's dot follows the same event stream as the nav badge
    // (§10, poll driven). Start from the value the main bundle stored, since
    // on a hard refresh the event can arrive before this page mounts.
    try {
      const stored = JSON.parse(
        localStorage.getItem("SDR:dp:unread.v1") || "null"
      ) as { n?: unknown } | null;
      if (stored && typeof stored.n === "number") setUnread(stored.n);
    } catch {
      /* the badge starts at zero */
    }
    window.addEventListener("sdr:unread-changed", (event) => {
      const detail = (event as CustomEvent<number>).detail;
      setUnread(detail || 0);
    });
    // The nav badge links to ?view=follow; React Router does not remount the
    // page for a search-only change, so poll the location once a second.
    setInterval(syncViewFromLocation, 1000);
    // The relative time refreshes itself every minute.
    setInterval(() => {
      if (_dp.refs.updated) {
        _dp.refs.updated.textContent = relTime(_dp.fetchedAt);
      }
    }, 60_000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}

runDiscover();
