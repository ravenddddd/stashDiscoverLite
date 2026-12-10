import type { SceneStateFilter } from "@/config/scene-state";
import { defaultSortDir, sortOptions, type SortKey } from "@/config/sort";
import type { QuickValue } from "@/features/filter/quick";
import { pageActions } from "@/features/core/context";
import { pageState, setPageSize } from "@/features/core/state";
import { SceneSourceSwitch } from "@/features/core/scene-source-switch";
import { FilteredToolbar } from "@/ui/scene-list/filtered-toolbar";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

/**
 * The toolbar every scene list draws.
 *
 * The feeds and the search mode ask the same controls the same question; only
 * the search box differs (live typing vs one submitted term) and only the
 * search mode hides the filter button until it has a window. The caller owns
 * the quick values and the criteria appliers, because those are the parts the
 * two lists wire through different criteria shapes.
 */
export function SceneToolbar(props: {
  /** The dataset key: names the sort keys and which list a page size restarts. */
  view: string;
  /** The filter dialog's trigger; omitted while there is nothing to filter. */
  filterButton?: unknown;
  perPage: number;
  zoom: number;
  onZoom(zoom: number): void;
  /** A quiet fact drawn at the far right of the row. */
  status?: unknown;
  /** Submit on Enter instead of searching as the reader types (search mode). */
  manual?: boolean;
  onSubmit?(value: string): void;
  released: QuickValue<boolean>;
  owned: QuickValue<boolean>;
  sceneState: QuickValue<SceneStateFilter | null>;
  onReleasedOnly(only: boolean): void;
  onIncludeOwned(on: boolean): void;
  onSceneState(next: SceneStateFilter): void;
}): unknown {
  const choice = { key: pageState.sortKey, dir: pageState.sortDir };
  const setSort = (key: SortKey, dir: "asc" | "desc"): void => {
    pageActions().setSort?.(key, dir);
  };
  return (
    <FilteredToolbar
      filterButton={props.filterButton}
      search={pageState.search}
      onSearch={(value) => pageActions().setSearch?.(value)}
      manual={props.manual}
      onSubmit={props.onSubmit}
      sortBy={choice.key}
      sortOptions={sortOptions(props.view)}
      onSortBy={(key) => {
        const next = key as SortKey;
        setSort(next, defaultSortDir(next));
      }}
      onReshuffleSort={() => setSort("random", choice.dir)}
      sortDirection={choice.dir}
      onSortDirection={(direction) => setSort(choice.key, direction)}
      perPage={props.perPage}
      onPerPage={(size) => {
        setPageSize(size);
        pageActions().restartDataset?.(props.view);
      }}
      zoom={props.zoom}
      onZoom={props.onZoom}
      showReleased
      releasedOnly={props.released.value}
      releasedFrozen={props.released.frozen}
      onReleasedOnly={props.onReleasedOnly}
      includeOwned={props.owned.value}
      includeOwnedFrozen={props.owned.frozen}
      onIncludeOwned={props.onIncludeOwned}
      sceneState={props.sceneState.value ?? undefined}
      sceneStateFrozen={props.sceneState.frozen}
      onSceneState={props.onSceneState}
      status={props.status}
      sourceSwitch={<SceneSourceSwitch />}
    />
  );
}
