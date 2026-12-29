import {
  usePageListBinding,
  type SceneQuickFilters,
} from "@/features/core/list-binding";
import { pageActions } from "@/features/core/context";
import { setPageSize } from "@/features/core/state";
import { SceneSourceSwitch } from "@/features/core/scene-source-switch";
import { ListToolbar } from "@/ui/scene-list/list-binding";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

/**
 * The toolbar every Discover scene list draws.
 *
 * The feeds and the search mode read the page layer, so one binding answers
 * the controls the same way the entity pages' list does; only the search box
 * differs (live typing vs one submitted term) and only the page size's own
 * restart differs (a feed restarts its dataset, an entity page turns to page
 * 1). The caller supplies the criteria's quick values, because the feed knows
 * when its settings landed.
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
  /** A control of its own, e.g. the subscription feed's refresh menu. */
  extra?: unknown;
  /** Renders the control beside the search box with the current draft. */
  searchSwitch?: (draft: string) => unknown;
  /** Submit on Enter instead of searching as the reader types (search mode). */
  manual?: boolean;
  onSubmit?(value: string): void;
  /** The criteria's quick values (see `useSceneQuickFilters`). */
  quick: SceneQuickFilters;
}): unknown {
  return (
    <ListToolbar
      binding={usePageListBinding({
        view: props.view,
        perPage: props.perPage,
        onPerPage: (size) => {
          setPageSize(size);
          pageActions().restartDataset?.(props.view);
        },
        zoom: props.zoom,
        onZoom: props.onZoom,
        quick: props.quick,
        manual: props.manual,
        onSubmit: props.onSubmit,
      })}
      slots={{
        filterButton: props.filterButton,
        status: props.status,
        extra: props.extra,
        searchSwitch: props.searchSwitch,
        sourceSwitch: <SceneSourceSwitch />,
      }}
      showReleased
    />
  );
}
