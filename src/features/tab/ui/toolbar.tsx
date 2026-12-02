/**
 * The tab's toolbar, wired to the tab's store and controller.
 *
 * The markup and the shared controls live in `FilteredToolbar`; this file
 * only supplies the tab's values and its two surface-specific pieces (the
 * scan menu — new releases now, or the whole filmography as a task — and the
 * selection bar). The Discover performer page renders the same toolbar with
 * its own state.
 */
import { t } from "@/lib/i18n";
import { useTabView } from "@/features/tab/state/tab-view";
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  faRotate,
  Icon,
} from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { FilteredToolbar } from "@/ui/scene-list/toolbar";
import { TabStatus } from "./status";
import { SourceSwitch } from "@/ui/source-switch";
import { SelectionBar } from "./selection-bar";
import {
  changePerPage,
  scanEntity,
  scanLatest,
  setCacheOnly,
  setReleasedOnly,
  setSceneState,
  setSearchQuery,
  setSort,
  setSource,
  setZoom,
} from "../controller";
import { cacheOnlyForced } from "@/config/cache-preference";
import { defaultDirFor, sortOptions, type SortKey } from "@/config/sort";
import { tabSortImplied } from "../data/sources";
import { sessionState as _state } from "@/features/tab/state/session";
import { filterNeedsCache } from "@/ui/scene-filter/host";

export function TabToolbar(props: { filterButton?: unknown }): unknown {
  const state = useTabView((view) => view.toolbar);

  if (!state.visible) return null;

  const locked = !state.filterable;
  // The cache switch locks for a reason the reader can see: a stored whole
  // list, a search or a stored-rows sort (both need local rows), or a decision
  // view over the plugin's own records.
  const sortImplied = tabSortImplied();
  const searching = (state.searchQuery || "").trim().length > 0;
  // A criterion the page cannot ask of a source is a lock too: the list is a
  // stored-rows read whether or not the switch was flipped.
  const criteriaForceCache = filterNeedsCache({
    criteria: _state.criteria,
  });
  const cacheLocked =
    cacheOnlyForced(state.sceneState) ||
    state.filterable ||
    sortImplied ||
    searching ||
    criteriaForceCache;
  const cacheLockedHint = t(
    state.filterable
      ? "dp.cache.stored"
      : searching
        ? "dp.cache.searched"
        : sortImplied
          ? "dp.cache.sorted"
          : "dp.cache.locked"
  );

  return (
    <FilteredToolbar
      search={state.searchQuery}
      onSearch={(query) => void setSearchQuery(query)}
      // A search and a sort both read the store, so neither waits for the
      // whole filmography; only the scan button's mode does.
      searchLocked={false}
      filterButton={props.filterButton}
      sortBy={state.sortKey}
      sortOptions={sortOptions("tab")}
      onSortBy={(key) => {
        const next = key as SortKey;
        void setSort(next, defaultDirFor(next));
      }}
      onReshuffleSort={() =>
        void setSort("random", state.sortDir === "ASC" ? "asc" : "desc")
      }
      sortDirection={state.sortDir === "ASC" ? "asc" : "desc"}
      onSortDirection={(direction) => void setSort(state.sortKey, direction)}
      // A paged list can sort from the store; only its search box waits for
      // the whole filmography.
      sortLocked={false}
      perPage={state.perPage}
      onPerPage={(size) => void changePerPage(size)}
      zoom={state.zoom}
      onZoom={setZoom}
      locked={locked}
      selecting={state.selecting}
      releasedOnly={state.releasedOnly}
      onReleasedOnly={(on) => void setReleasedOnly(on)}
      // The page layer, like the released and scene filters: the read
      // restarts at page 1 when it changes.
      cacheOnly={
        state.cacheOnly || sortImplied || searching || criteriaForceCache
      }
      cacheOnlyLocked={cacheLocked}
      cacheOnlyLockedHint={cacheLockedHint}
      onCacheOnly={(on) => void setCacheOnly(on)}
      sceneState={state.sceneState}
      onSceneState={(next) => void setSceneState(next)}
      extra={
        // Both actions are about the source's list, not the rows on screen,
        // so the menu stays up in either mode: "new releases" is the head walk
        // the TTL refresh does, and the full scan is the queued `Scan` task.
        <Dropdown className="sdl-tab-scan">
          <DropdownToggle
            variant="secondary"
            id="sdl-tab-scan-toggle"
            title={t("tab.scan.title")}
            aria-label={t("tab.scan.title")}
          >
            <Icon icon={faRotate} />
          </DropdownToggle>
          <DropdownMenu>
            <DropdownItem onClick={() => void scanLatest()}>
              {t("tab.scan.latest")}
            </DropdownItem>
            <DropdownItem onClick={() => void scanEntity()}>
              {t("tab.scan.button")}
            </DropdownItem>
          </DropdownMenu>
        </Dropdown>
      }
      status={<TabStatus />}
      sourceSwitch={
        <SourceSwitch
          id="sdl-tab-source"
          options={state.sourceOptions}
          value={state.sourceEndpoint}
          onPick={(endpoint) => void setSource(endpoint)}
        />
      }
      selection={state.selecting ? <SelectionBar /> : null}
    />
  );
}
