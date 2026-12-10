/**
 * The tab's toolbar, wired to the tab's store and controller.
 *
 * The markup and the shared controls live in `FilteredToolbar`; this file
 * only supplies the tab's values and its scan menu (new releases now, or the
 * whole filmography as a task). The Discover performer page renders the same
 * toolbar with its own state.
 */
import { t } from "@/lib/i18n";
import { useTabStore } from "@/features/discover-tab/state/session";
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  faRotate,
  Icon,
} from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import { FilteredToolbar } from "@/ui/scene-list/filtered-toolbar";
import { TabStatus } from "./status";
import { SourceSwitch } from "@/ui/source/source-switch";
import {
  changePerPage,
  scanEntity,
  scanLatest,
  setIncludeOwned,
  setReleasedOnly,
  setSceneState,
  setSearchQuery,
  setSort,
  setSource,
  setZoom,
} from "../controller";
import { defaultSortDir, sortOptions, type SortKey } from "@/config/sort";

export function TabToolbar(props: { filterButton?: unknown }): unknown {
  const state = useTabStore();

  return (
    <FilteredToolbar
      search={state.searchQuery}
      onSearch={(query) => void setSearchQuery(query)}
      filterButton={props.filterButton}
      sortBy={state.sortKey}
      sortOptions={sortOptions("tab")}
      onSortBy={(key) => {
        const next = key as SortKey;
        void setSort(next, defaultSortDir(next));
      }}
      onReshuffleSort={() =>
        void setSort("random", state.sortDir === "ASC" ? "asc" : "desc")
      }
      sortDirection={state.sortDir === "ASC" ? "asc" : "desc"}
      onSortDirection={(direction) => void setSort(state.sortKey, direction)}
      perPage={state.perPage}
      onPerPage={(size) => void changePerPage(size)}
      zoom={state.zoom}
      onZoom={setZoom}
      releasedOnly={state.releasedOnly}
      releasedFrozen={state.releasedFrozen}
      onReleasedOnly={(on) => void setReleasedOnly(on)}
      includeOwned={state.includeOwned}
      includeOwnedFrozen={state.ownedFrozen}
      onIncludeOwned={(on) => void setIncludeOwned(on)}
      sceneState={state.sceneState}
      sceneStateFrozen={state.sceneStateFrozen}
      onSceneState={(next) => void setSceneState(next)}
      extra={
        // Both actions are about the source's list, not the rows on screen,
        // so the menu stays up in either mode: "new releases" is the head walk
        // the TTL refresh does, and the full scan is the queued `Scan` task.
        <Dropdown className="sdl-tab-scan">
          <Tip label={t("sdl.discoverTab.scan.title")}>
            <DropdownToggle
              variant="secondary"
              id="sdl-tab-scan-toggle"
              aria-label={t("sdl.discoverTab.scan.title")}
            >
              <Icon icon={faRotate} />
            </DropdownToggle>
          </Tip>
          <DropdownMenu>
            <DropdownItem onClick={() => void scanLatest()}>
              {t("sdl.discoverTab.scan.latest")}
            </DropdownItem>
            <DropdownItem onClick={() => void scanEntity()}>
              {t("sdl.discoverTab.scan.full")}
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
    />
  );
}
