/**
 * The Discover page's entry: it composes the page from the modules the page
 * was split into, hands the shell its actions, and reacts to the events the
 * main bundle sends.
 *
 * This is a separate script from the main bundle and reaches it through
 * `window.SDR` only. The navigation entry and the route shell belong to the
 * main bundle; this file provides the page component (`SDR.discoverMount`, then
 * the readiness signal) and everything the page renders.
 */
import { setLocale, setNativeFormatter, storedLocale } from "@/lib/i18n";
import { sweepOrphanCaches } from "./data/cache";
import {
  configureDatasets,
  getDiscoverData,
  getTrendingData,
  getTrendingPerformers,
} from "./data/datasets";
import {
  invalidateLocalMemos,
  loadLinkedPerformers as loadLinkedPerformersFor,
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
import { Page, switchPerfTab, switchView } from "./page";
import { openPerfFilter, openPerformer } from "./views/perf-panel";
import { storePrefs } from "./prefs";
import { dpPrefs, notifyPage, pageState as _dp, setPrefsMirror } from "./state";

/** The main bundle's surface as this page uses it. */
interface DiscoverBridge {
  version?: string;
  discoverMount?: unknown;
  /** Resolves the route shell's readiness promise. */
  markDiscoverReady?(): void;
  dp: Record<string, unknown>;
  decisions?: {
    reload(): Promise<void>;
    ready(): Promise<void>;
    isIgnored(endpoint: string, sceneId: string): boolean;
    isWanted(endpoint: string, sceneId: string): boolean;
    keys(kind: "ignored" | "wanted"): string[];
    set(
      kind: "ignored" | "wanted",
      endpoint: string,
      sceneId: string
    ): Promise<{ ok: boolean; key: string }>;
    clear(
      kind: "ignored" | "wanted",
      endpoint: string,
      sceneId: string
    ): Promise<{ ok: boolean; key: string }>;
    clearKey(kind: "ignored" | "wanted", key: string): Promise<{ ok: boolean }>;
    subscribe(listener: () => void): () => void;
  };
  layoutCardGrid(): void;
  toast(text: string, options?: Record<string, unknown>): void;
  callGQL(
    query: string,
    variables?: Record<string, unknown>
  ): Promise<Record<string, unknown>>;
  getStashBoxes(): Promise<BoxLike[]>;
  getPluginSettings(): Promise<Record<string, unknown>>;
  recentCutoffDate(days: number): string;
  /** Stash's own messages, formatted by the main bundle's Intl provider. */
  formatNative?(
    descriptor: { id: string },
    values?: Record<string, string | number>
  ): string;
  SCENE_SAVED_EVENT: string;
}

/** The slice of React this page uses; the real one comes from Stash. */
/** The slice of React this entry probes for; the page reads it lazily. */
interface ReactLike {
  createElement: unknown;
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
  // Stash's own catalog lives in the main bundle's i18n module (its Intl
  // bridge, which this script cannot import); ask it through the bridge.
  setNativeFormatter((descriptor, values) =>
    SDR.formatNative ? SDR.formatNative(descriptor, values) : descriptor.id
  );
  // The React this page renders with comes from Stash, never from a bundle.
  const pluginApi = (window as Window & { PluginApi?: { React?: ReactLike } })
    .PluginApi;
  if (!pluginApi?.React) {
    console.warn(
      "[SDR] discover.js: PluginApi/React unavailable on this Stash — page module skipped"
    );
    return;
  }

  // The page's colours inherit from Stash: text is the page's own colour and
  // every surface is that colour at low alpha (see the token block in
  // src/styles/index.css). Nothing is measured, so a theme that only replaces
  // Stash's rules is followed through the rules themselves.

  // The actions a view may take; the functions themselves live in the shell,
  // the data module and the views.
  setPageActions({
    render: notifyPage,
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
    openPerformer,
    switchPerfTab: (tab) => {
      switchPerfTab(tab);
    },
    // v20 has no per-performer ignore: a decision is one scene on one source.
    ignoredPerformers: () => ({}),
    layoutCards: () => {
      SDR.layoutCardGrid();
    },
    restoreIgnore: () => false,
    toast: (text, options) => {
      SDR.toast(text, options);
    },
    // The page asks for one shape per call; the bridge answers with the JSON.
    callGQL: (query, variables) =>
      SDR.callGQL(query, variables) as Promise<never>,
  });

  // The data orchestration repaints through the same change signal.
  setDataHandlers({ repaint: notifyPage });

  // A preference write is mirrored into the server store by the main bundle.
  setPrefsMirror(storePrefs);

  // yml settings (server side) cover the low-frequency items; localStorage
  // preferences (written by the modal) cover the rest. The local queries take
  // the GraphQL client as an argument so the source module stays free of the
  // SDR bridge.
  function loadLinkedPerformers(endpoints: readonly string[] | null) {
    return loadLinkedPerformersFor(endpoints, SDR.callGQL);
  }

  // The dataset entry points live in data/datasets.ts; everything they need
  // from this bundle arrives through one configuration object.
  configureDatasets({
    getStashBoxes: () => SDR.getStashBoxes(),
    getPluginSettings: () => SDR.getPluginSettings(),
    recentCutoffDate: (days: number) => SDR.recentCutoffDate(days),
    loadLinked: loadLinkedPerformers,
  });

  // Console access for verifying the data layer (P2) and the stores (P4/P5).
  SDR.dp = {
    getDiscoverData,
    getTrendingData,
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
    void SDR.decisions?.reload();
    _dp.d = {};
    _dp.err = {};
    ensureData(viewDataKeys(_dp.view));
    notifyPage();
  });

  // The main bundle's route shell renders this and waits for the signal.
  SDR.discoverMount = Page;
  try {
    SDR.markDiscoverReady?.();
  } catch {
    /* the shell's loading dots simply stay a moment longer */
  }

  // After an import the local memos are stale: rebuild the latest dataset
  // (the cache stays; buildResult re-filters with the new ownedKeys) and mark
  // the saved scene read.
  let savedDebounce: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener(SDR.SCENE_SAVED_EVENT, () => {
    clearTimeout(savedDebounce);
    savedDebounce = setTimeout(() => {
      if (!_dp.refs.content) return;
      _dp.d.latest = null;
      ensureData(["latest"]);
    }, 400);
  });

  function init(): void {
    console.log("[SDR] discover.js v" + (SDR.version || "?") + " loaded");
    // The read/unread records are gone; drop the keys a previous version left.
    try {
      localStorage.removeItem("SDR:dp:read.v1");
      localStorage.removeItem("SDR:dp:unread.v1");
      localStorage.removeItem("SDR:dp:notify");
    } catch {
      /* storage unavailable: nothing to clean */
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}

runDiscover();
