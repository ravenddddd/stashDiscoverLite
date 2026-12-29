/**
 * What a scene list surface supplies to the shared entity works view.
 *
 * The standalone entity pages and the injected Discover tab keep their reads,
 * addresses and stores in different places. Below those differences they draw
 * one list, so the host groups the read, the filter state and the list
 * controls the surface needs, plus the slots the surface cannot build alone.
 */
import type { EntityWorkItem } from "@/data/entity-works";
import type { WindowNumbers } from "@/data/window-pager";
import type { SortDir, SortKey } from "@/config/sort";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import type { SceneItem } from "@/features/scene-card";
import type { ListTurn } from "@/ui/scene-list/view";

/** The page fields the surface reads; a host may hold more beside them. */
export interface EntityWorksSurfacePage {
  items: readonly EntityWorkItem[];
  window?: WindowNumbers | null;
}

export interface EntityWorksSurfaceRead {
  /** The last page the host read; the surface projects its rows. */
  page: EntityWorksSurfacePage | null;
  /** A blocking read is in flight. */
  loading?: boolean;
  /** Why the last read failed, in words; null otherwise. */
  error?: string | null;
  /** The total is a reach, not a confirmed count. */
  approximate?: boolean;
  /** Move to a page; the host writes the address or queues the read. */
  onPage(page: number): void | Promise<void>;
  /** The controller's own page turn (the injected tab's dialog edges). */
  turn?: ListTurn;
  /** Repaint after a default turn (the standalone entity page). */
  repaint?(): void;
  /** Retry the failed read. */
  onRetry?(): void;
  /** Write a corrected page number when the read says this page is past the end. */
  onPageOutOfRange?(page: number): void;
}

export interface EntityWorksSurfaceFilter {
  /** The criteria, as the address's `c=` values. */
  criteria: readonly string[];
  /** The list's free-text search. */
  search: string;
  /** Whether the address names criteria of its own. */
  seeded: boolean;
  /** The settings the quick controls fall back to. */
  settings: Record<string, unknown> | null | undefined;
  /** The source whose stored entities the pickers offer. */
  endpoint: string;
  /** The list's own filter scope (the entity it is scoped to). */
  scope?: Record<string, unknown>;
  /** Rows the list holds now, for the filter dialog's count. */
  filterTotal: number;
  /** Write the dialog's or a quick control's model back and re-read. */
  apply(next: ListFilterModel): void;
  /** Commit a toolbar search. */
  setSearch(query: string): void;
  /** Commit a sort choice. */
  setSort(key: SortKey, dir: SortDir): void;
  /** Change the page size; the host returns to page 1. */
  setPerPage(size: number): void;
}

export interface EntityWorksSurfaceList {
  /** The page on screen. */
  page: number;
  perPage: number;
  /** The list's view key (the sort menu's options). */
  view: string;
  sortBy: SortKey;
  sortDir: SortDir;
}

export interface EntityWorksSurfaceSlots {
  /** The entity's source switch. */
  sourceSwitch?: unknown;
  /** A surface-specific control (the scan menu). */
  extra?: unknown;
  /** A quiet fact at the far right (the status line). */
  status?: unknown;
}

export interface EntityWorksSurfaceHost {
  read: EntityWorksSurfaceRead;
  filter: EntityWorksSurfaceFilter;
  list: EntityWorksSurfaceList;
  slots?: EntityWorksSurfaceSlots;
  /** Open a card; defaults to the Discover page's dialog path. */
  onCardOpen?(item: SceneItem): void;
  /** A host revision that asks the decision projection to recompute. */
  repaintRevision?: number;
}
