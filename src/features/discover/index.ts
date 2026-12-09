/**
 * The Discover page's entry: it composes the page from the modules the page
 * was split into, hands the shell its actions, and reacts to the events the
 * tab sends.
 *
 * It is part of the main bundle now; the navigation entry and the route shell
 * (src/features/discover/nav.tsx) import `Page` straight from `./page`.
 */
import { callGQL } from "@/api/stash";
import { getStashBoxes } from "@/data/source-rows";
import { readPluginSettings } from "@/config/plugin-settings";
import { PLUGIN_VERSION, SCENE_SAVED_EVENT } from "@/constants";
import { recentCutoffDate } from "@/lib/dates";
import { reload as reloadDecisions } from "@/stores/decisions";
import { toast } from "@/ui/toast";
import { setDiscoverBridge } from "@/stores/discover-bridge";
import { configureDatasets } from "@/features/core/data/base";
import {
  invalidateLocalMemos,
  loadLinkedPerformers,
} from "@/features/core/data/source";
import { setPageActions } from "@/features/core/context";
import {
  ensureData,
  loadDataset,
  refreshDataset,
  restartDataset,
  setDataHandlers,
  turnDataset,
  viewDataKeys,
} from "./page-data";
import {
  applySceneFilter,
  entityNotFound,
  openEntitySource,
  setIncludeUpcoming,
  setPage,
  seedEntityCriteria,
  setPerformerFilter,
  reshufflePerformerSort,
  setPerformerMode,
  setPerformerSort,
  setSceneState,
  setSearch,
  setSort,
  submitSearch,
  setSourceEndpoint,
  switchPerfTab,
  switchStudioTab,
  switchTagTab,
  switchView,
} from "./page";
import { viewHref } from "./address";

/** The scene dialog's page edges: the registry every surface registers with. */
export {
  canTurnListPage as canTurnDiscoverListPage,
  turnListPage as turnDiscoverListPage,
} from "@/ui/scene-list/pager";
import {
  openPerformerFilter,
  openPerformer,
} from "@/features/entities/performer";
import { notifyPage, pageState as _dp } from "@/features/core/state";

/** The slice of React this page needs from Stash (the page reads it itself). */
interface ReactLike {
  createElement: unknown;
}

export function installDiscoverPage(): void {
  // The page renders with Stash's React, never a bundled copy.
  const pluginApi = (window as Window & { PluginApi?: { React?: ReactLike } })
    .PluginApi;
  if (!pluginApi?.React) {
    console.warn(
      "[SDL] PluginApi/React unavailable on this Stash — Discover page skipped"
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
    switchView,
    viewHref,
    ensureData,
    loadDataset,
    refreshDataset,
    turnDataset,
    restartDataset: (key) => void restartDataset(key),
    setPage,
    setSort,
    setFilter: (next) => applySceneFilter(next),
    seedSceneCriteria: () => seedEntityCriteria(),
    setSearch,
    submitSearch,
    setPerformerMode,
    setPerformerSort,
    reshufflePerformerSort,
    setPerformerFilter,
    setSourceEndpoint,
    openPerformerFilter,
    openPerformer,
    switchPerfTab,
    switchStudioTab,
    switchTagTab,
    entityNotFound,
    setIncludeUpcoming,
    setSceneState,
    openEntitySource,
    toast: (text, options) => {
      toast(text, options);
    },
    // The page asks for one shape per call; the client answers with the JSON.
    callGQL: (query, variables) => callGQL(query, variables) as Promise<never>,
  });

  // The settings page needs four things from this page and may not import it
  // (the architecture rules name that edge as a cycle); it calls these.
  setDiscoverBridge({
    boxes: () => (_dp.boxes as unknown[]) ?? [],
    setBoxes: (boxes) => {
      _dp.boxes = boxes;
      notifyPage();
    },
    reload: () => {
      _dp.d = {};
      _dp.err = {};
      _dp.page = 1;
      ensureData(viewDataKeys(_dp.view));
      notifyPage();
    },
    toast: (text, options) => toast(text as string, options),
  });

  // The data orchestration repaints through the same change signal.
  setDataHandlers({
    repaint: notifyPage,
    setPage: (page) => setPage(page),
  });

  // The dataset entry points live in features/scenes/data.ts and
  // features/performers/data.ts; everything they need from this bundle
  // arrives through one configuration object.
  configureDatasets({
    getStashBoxes,
    readPluginSettings,
    recentCutoffDate,
    loadLinked: loadLinkedPerformers,
  });

  // A scene was imported: the local memos are stale (ownedKeys changed), so
  // the cached rows still hold it until the next buildResult filters it out.
  window.addEventListener(SCENE_SAVED_EVENT, invalidateLocalMemos);

  // An ignore record changed (ignored here, undone, or restored on the
  // management page): rerun the pipeline over the cache. No new box request —
  // the ignored scenes are still in the cache and are pruned on the way out.
  window.addEventListener("sdl:ignore-changed", () => {
    void reloadDecisions();
    _dp.d = {};
    _dp.err = {};
    ensureData(viewDataKeys(_dp.view));
    notifyPage();
  });

  // After an import the local memos are stale: rebuild the subscription dataset
  // (the cache stays; buildResult re-filters with the new ownedKeys) and mark
  // the saved scene read.
  let savedDebounce: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener(SCENE_SAVED_EVENT, () => {
    clearTimeout(savedDebounce);
    savedDebounce = setTimeout(() => {
      if (!_dp.refs.content) return;
      _dp.d.subscribed = null;
      ensureData(["subscribed"]);
    }, 400);
  });

  console.log("[SDL] Discover page v" + PLUGIN_VERSION + " ready");
}
