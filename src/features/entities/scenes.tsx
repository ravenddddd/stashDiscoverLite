/**
 * The scene list every entity page ends with.
 *
 * The performer, studio and tag pages show the same thing, one entity's works
 * filtered and sorted. The list itself is the shared entity works surface;
 * this file adapts the page layer's state and actions to its host contract.
 */
import type { EntityWorkItem, EntityWorksPage } from "@/data/entity-works";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { pageActions } from "@/features/core/context";
import {
  pageFilterActions,
  usePageCriteriaSeeded,
} from "@/features/core/list-binding";
import { setPageSize, usePageStore } from "@/features/core/state";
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
  /** The page size this read answered at (clamped for stream reads). */
  perPage: number;
  /** The total is a reach, not a confirmed count: draw it as `?`. */
  approximate?: boolean;
  /** The quiet note at the right: how many rows, when the head was read. */
  status?: unknown;
  /** The ranking tab: the sort menu offers the ranking's own order. */
  hot?: boolean;
}): unknown {
  const criteria = usePageStore((state) => state.query.criteria);
  const search = usePageStore((state) => state.query.search);
  const seeded = usePageCriteriaSeeded();
  const endpoint = usePageStore((state) => state.navigation.sourceEndpoint);
  const page = usePageStore((state) => state.query.page);
  const view = usePageStore((state) => state.navigation.view);
  const sortBy = usePageStore((state) => state.query.sortKey);
  const sortDir = usePageStore((state) => state.query.sortDir);
  const actions = pageFilterActions();
  const host: EntityWorksSurfaceHost = {
    read: {
      page: props.page,
      loading: props.loading,
      error: props.error,
      approximate: props.approximate,
      onPage: props.onPage,
      onPageOutOfRange: setPageOutOfRange,
    },
    filter: {
      criteria,
      search,
      seeded,
      settings: pluginSettingsSnapshot(),
      endpoint: endpoint ?? "",
      scope: entityScope(),
      filterTotal: props.page?.count ?? 0,
      apply: actions.setFilter,
      setSearch: actions.setSearch,
      setSort: actions.setSort,
      setPerPage: (size) => {
        setPageSize(size);
        pageActions().setPage?.(1);
      },
    },
    list: {
      page,
      perPage: props.perPage,
      view: props.hot ? "trending" : view,
      sortBy,
      sortDir,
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
  const { navigation } = usePageStore.getState();
  if (navigation.performerId)
    return { performer: navigation.performerId, missing_only: true };
  if (navigation.studioId)
    return { studio: navigation.studioId, missing_only: true };
  if (navigation.tagId) return { tag: navigation.tagId, missing_only: true };
  return undefined;
}
