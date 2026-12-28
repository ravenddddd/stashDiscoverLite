/**
 * A list's controls as one object, and the one component that draws them.
 *
 * Every scene list asks the toolbar the same questions and answers them from
 * its own state: the injected tab reads its session, the Discover lists and
 * the entity pages read the page layer. A surface builds a `ListBinding` —
 * values on the left, write-backs on the right — and the slots its state
 * alone knows about; `ListToolbar` maps the pair onto the presentational
 * `FilteredToolbar`, so no surface assembles the props row itself.
 */
import type { SceneStateFilter } from "@/config/scene-state";
import type { SortOptionView } from "@/config/sort";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { FilteredToolbar } from "./filtered-toolbar";

/** The toolbar's values and write-backs, one object per list surface. */
export interface ListBinding {
  search: string;
  onSearch(value: string): void;
  /**
   * Submit on Enter instead of searching as the reader types. The search
   * mode's box asks the source, so one term is one request.
   */
  manual?: boolean;
  /** The submitted term; only meaningful with `manual`. */
  onSubmit?(value: string): void;
  /** The sort key in use (config/sort). */
  sortBy: string;
  /** The keys the control offers: Stash's own message ids, or plugin labels. */
  sortOptions?: SortOptionView[];
  onSortBy(key: string): void;
  /** Draws Stash's reshuffle button beside the arrow while sorting randomly. */
  onReshuffleSort?(): void;
  sortDirection: "asc" | "desc";
  onSortDirection(direction: "asc" | "desc"): void;
  perPage: number;
  onPerPage(size: number): void;
  zoom: number;
  onZoom(zoom: number): void;
  /** Whether scenes the library already owns are in the list. */
  includeOwned?: boolean;
  /** The criterion holds a shape the switch cannot draw. */
  includeOwnedFrozen?: boolean;
  onIncludeOwned?(on: boolean): void;
  /** The tri-state scene filter; null means no state filter is applied. */
  sceneState?: SceneStateFilter | null;
  /** The criterion holds a shape the state button cannot draw. */
  sceneStateFrozen?: boolean;
  onSceneState?(next: SceneStateFilter): void;
  releasedOnly: boolean;
  /** The criterion holds a shape the switch cannot draw. */
  releasedFrozen?: boolean;
  onReleasedOnly(on: boolean): void;
}

/**
 * The parts of the row the surface's own state supplies: the filter dialog's
 * trigger, its own filter group, the scan menu, the list note and the entity's
 * source switch. Each is drawn only when the surface has one.
 */
export interface ListSlots {
  filterButton?: unknown;
  /** A surface's own filter group, before the scene filters and its divider. */
  filters?: unknown;
  /** A control of its own, e.g. the discover tab's scan menu. */
  extra?: unknown;
  /** A quiet fact at the far right, e.g. how many rows are stored here. */
  status?: unknown;
  /** Renders the control beside the search box with the current draft. */
  searchSwitch?: (draft: string) => unknown;
  /** The entity's source switch, drawn after the page size. */
  sourceSwitch?: unknown;
}

/** One list's toolbar: the binding it supplies, and its own slots. */
export function ListToolbar(props: {
  binding: ListBinding;
  slots?: ListSlots;
  /** Hide the date sort (a ranking's own order is the sort). */
  showSort?: boolean;
  /** Hide the released switch (a surface that is not date-windowed). */
  showReleased?: boolean;
}): unknown {
  const slots = props.slots ?? {};
  return (
    <FilteredToolbar
      {...props.binding}
      showSort={props.showSort}
      showReleased={props.showReleased}
      filterButton={slots.filterButton}
      searchSwitch={slots.searchSwitch}
      filters={slots.filters}
      extra={slots.extra}
      status={slots.status}
      sourceSwitch={slots.sourceSwitch}
    />
  );
}
