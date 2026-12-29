/**
 * The Discover page's entry: it composes the page from the modules the page
 * was split into, hands the shell its actions, and reacts to the events the
 * tab sends.
 *
 * It is part of the main bundle now; the navigation entry and the route shell
 * (src/features/discover/nav.tsx) import `Page` straight from `./page`.
 */
import { callGQL } from "@/api/stash";
import {
  type StashBox,
  getStashBoxes,
  useStashBoxes,
} from "@/data/source-rows";
import { readPluginSettings } from "@/config/plugin-settings";
import { PLUGIN_VERSION } from "@/constants";
import { recentCutoffDate } from "@/lib/dates";
import { toast } from "@/ui/toast";
import { setDiscoverBridge } from "@/stores/discover-bridge";
import { configureDatasets } from "@/features/core/data/base";
import { loadLinkedPerformers } from "@/features/core/data/source";
import { setPageActions } from "@/features/core/context";
import {
  ensureData,
  loadDataset,
  refreshDataset,
  refreshStreamDataset,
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
  setSearchBy,
  setSourceEndpoint,
  switchPerfTab,
  switchStudioTab,
  switchTagTab,
  switchView,
} from "./page";
import { viewHref } from "./address";
import {
  openPerformerFilter,
  openPerformer,
} from "@/features/entities/performer";
import {
  resetPageDatasets,
  setPageBoxes,
  setPageQuery,
  usePageStore,
} from "@/features/core/state";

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
  // src/styles/base.css). Nothing is measured, so a theme that only replaces
  // Stash's rules is followed through the rules themselves.

  // The actions a view may take; the functions themselves live in the shell,
  // the data module and the views.
  setPageActions({
    switchView,
    viewHref,
    ensureData,
    loadDataset,
    refreshDataset,
    turnDataset,
    restartDataset: (key) => void restartDataset(key),
    refreshStream: (key) => refreshStreamDataset(key),
    setPage,
    setSort,
    setFilter: (next) => applySceneFilter(next),
    seedSceneCriteria: () => seedEntityCriteria(),
    setSearch,
    submitSearch,
    setSearchBy,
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
    boxes: () => usePageStore.getState().sources.boxes,
    setBoxes: (boxes) => {
      setPageBoxes(boxes);
      const next = boxes as StashBox[];
      const current = useStashBoxes.getState().boxes ?? [];
      const same =
        current.length === next.length &&
        current.every(
          (box, index) =>
            box.endpoint === next[index]?.endpoint &&
            box.name === next[index]?.name
        );
      if (!same) useStashBoxes.getState().publish(next);
    },
    reload: () => {
      resetPageDatasets();
      setPageQuery({ page: 1 });
      ensureData(viewDataKeys(usePageStore.getState().navigation.view));
    },
    toast: (text, options) => toast(text as string, options),
  });

  setDataHandlers({ setPage });

  // The dataset entry points live in features/scenes/data.ts and
  // features/performers/data.ts; everything they need from this bundle
  // arrives through one configuration object.
  configureDatasets({
    getStashBoxes,
    readPluginSettings,
    recentCutoffDate,
    loadLinked: loadLinkedPerformers,
  });

  console.log("[SDL] Discover page v" + PLUGIN_VERSION + " ready");
}
