/**
 * The tab's toolbar, wired to the tab's store and controller.
 *
 * The markup and the shared controls live in `FilteredToolbar`; this file
 * only supplies the tab's values and its two surface-specific pieces (the
 * scan button while the list is one page of a date list, and the selection
 * bar). The Discover performer page renders the same toolbar with its own
 * state.
 */
import { t } from "@/lib/i18n";
import { useTabView } from "@/features/tab/state/tab-view";
import { Button } from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { FilteredToolbar } from "@/ui/filtered-toolbar";
import { TabStatus } from "./status";
import { SourceSwitch } from "@/ui/source-switch";
import { SelectionBar } from "./selection-bar";
import {
  changePerPage,
  changeSort,
  scanEntity,
  setCacheOnly,
  setReleasedOnly,
  setSceneState,
  setSearchQuery,
  setSource,
  setZoom,
} from "../controller";
import { cacheOnlyForced } from "@/config/cache-preference";

export function TabToolbar(): unknown {
  const state = useTabView((view) => view.toolbar);

  if (!state.visible) return null;

  const locked = !state.filterable;
  // Two reasons lock the cache switch, and they read differently: a stored
  // whole list has nothing left to fetch, while a decision view is a view of
  // the plugin's own records.
  const cacheLockedHint = t(
    state.filterable ? "dp.cache.stored" : "dp.cache.locked"
  );

  return (
    <FilteredToolbar
      search={state.searchQuery}
      onSearch={setSearchQuery}
      sortDirection={state.sortDir === "ASC" ? "asc" : "desc"}
      onSortDirection={(direction) =>
        changeSort(direction === "asc" ? "ASC" : "DESC")
      }
      perPage={state.perPage}
      onPerPage={(size) => void changePerPage(size)}
      zoom={state.zoom}
      onZoom={setZoom}
      locked={locked}
      selecting={state.selecting}
      releasedOnly={state.releasedOnly}
      onReleasedOnly={(on) => void setReleasedOnly(on)}
      // The page layer, like the released and scene filters: the read
      // restarts at page 1 when it changes. A decision filter or a stored
      // whole list has no source answer to switch to, so it is drawn locked.
      cacheOnly={state.cacheOnly}
      cacheOnlyLocked={cacheOnlyForced(state.sceneState) || state.filterable}
      cacheOnlyLockedHint={cacheLockedHint}
      onCacheOnly={(on) => void setCacheOnly(on)}
      sceneState={state.sceneState}
      onSceneState={(next) => void setSceneState(next)}
      extra={
        locked ? (
          <Button variant="secondary" onClick={() => void scanEntity()}>
            {t("tab.scan.button")}
          </Button>
        ) : null
      }
      status={<TabStatus />}
      sourceSwitch={
        <SourceSwitch
          id="sdr-tab-source"
          options={state.sourceOptions}
          value={state.sourceEndpoint}
          onPick={(endpoint) => void setSource(endpoint)}
        />
      }
      selection={state.selecting ? <SelectionBar /> : null}
    />
  );
}
