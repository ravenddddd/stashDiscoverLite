/**
 * The scene list every entity page ends with.
 *
 * The performer, studio and tag pages show the same thing, one entity's works
 * filtered and sorted. The list itself is the shared entity works surface;
 * this file adapts the page layer's state and actions to its host contract.
 */
import type { EntityWorkItem, EntityWorksPage } from "@/data/entity-works";
import { React } from "@/ui/react";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { pageActions } from "@/features/core/context";
import {
  pageCriteriaSeeded,
  pageFilterActions,
} from "@/features/core/list-binding";
import { pageSize, pageState, setPageSize } from "@/features/core/state";
import {
  EntityWorksSurface,
  type EntityWorksSurfaceHost,
} from "@/features/entity-works";

/** The item shape the card and the scene dialog read. */
export type SceneItemLike = EntityWorkItem;

/** One entity's works, one page at a time. */
export function FilterScenes(props: {
  /** The page the read answered; null while the first one runs. */
  page: EntityWorksPage | null;
  /** The read is in flight (the previous page stays on screen). */
  loading?: boolean;
  /** Why the read failed, in words; the shell draws the error panel. */
  error?: string | null;
  /** The pager's window changed: write the page and read it. */
  onPage(next: number): void | Promise<void>;
  /** The entity's source switch, drawn after the page size. */
  sourceSwitch?: unknown;
  /** A surface-specific control, e.g. the discover tab's scan menu. */
  extra?: unknown;
  /** The total is a reach, not a confirmed count: draw it as `?`. */
  approximate?: boolean;
  /** The quiet note at the right: how many rows, when the head was read. */
  status?: unknown;
  /** The ranking tab: the sort menu offers the ranking's own order. */
  hot?: boolean;
}): unknown {
  const [perPage, setPerPageState] = React.useState(() => pageSize());
  const actions = pageFilterActions();
  const host: EntityWorksSurfaceHost = {
    read: {
      page: props.page,
      loading: props.loading,
      error: props.error,
      approximate: props.approximate,
      onPage: props.onPage,
      repaint: () => pageActions().render(),
      onPageOutOfRange: setPageOutOfRange,
    },
    filter: {
      criteria: pageState.criteria,
      search: pageState.search,
      seeded: pageCriteriaSeeded(),
      settings: pluginSettingsSnapshot(),
      endpoint: pageState.sourceEndpoint ?? "",
      scope: entityScope(),
      filterTotal: props.page?.count ?? 0,
      apply: actions.setFilter,
      setSearch: actions.setSearch,
      setSort: actions.setSort,
      setPerPage: (size) => {
        setPageSize(size);
        setPerPageState(size);
        pageActions().setPage?.(1);
      },
    },
    list: {
      page: pageState.page,
      perPage,
      view: props.hot ? "trending" : pageState.view,
      sortBy: pageState.sortKey,
      sortDir: pageState.sortDir,
    },
    slots: {
      sourceSwitch: props.sourceSwitch,
      extra: props.extra,
      status: props.status,
    },
  };
  return <EntityWorksSurface host={host} />;
}

/** The corrected page number the list writes when the read ends early. */
function setPageOutOfRange(next: number): void {
  pageActions().setPage?.(next);
}

/** The entity the page is about, as the picker's scene filter reads it. */
function entityScope(): Record<string, unknown> | undefined {
  const state = pageState;
  if (state.performerId)
    return { performer: state.performerId, missing_only: true };
  if (state.studioId) return { studio: state.studioId, missing_only: true };
  if (state.tagId) return { tag: state.tagId, missing_only: true };
  return undefined;
}
