/**
 * The scene list every entity page ends with.
 *
 * The performer, studio and tag pages show the same thing — one entity's
 * works, filtered and sorted — so the list and its toolbar live here once.
 * The read is a page of the store (`data/entity-works`): the caller supplies
 * that page and the page turn, and everything below is the shared shell
 * (`ui/scene-list`) with its index, pager and dialog edges.
 *
 * The page number rides in the address (`?p=`) with the other page-layer
 * choices, so writing the address from elsewhere cannot drop it, and
 * back/forward move the list.
 */
import type { EntityWorkItem, EntityWorksPage } from "@/data/entity-works";
import { React } from "@/ui/react";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { t } from "@/lib/i18n";
import { pageActions } from "@/features/core/context";
import {
  pageListBinding,
  useSceneQuickFilters,
} from "@/features/core/list-binding";
import { pageSize, pageState, setPageSize } from "@/features/core/state";
import { ListToolbar } from "@/ui/scene-list/list-binding";
import { useSceneFilter } from "@/features/filter";
import {
  filterItemsBySceneState,
  sceneStateKeyOf,
} from "@/features/filter/decision-visibility";
import { filterFromPage } from "@/features/filter/host";
import { useDecisionRepaint } from "@/stores/decision-repaint";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import { useSceneList } from "@/ui/scene-list/use-scene-list";
import { SceneGrid, SceneListView } from "@/ui/scene-list/view";
import { pagerFromWindow } from "@/data/window-pager";
import { DiscoverSceneCard, type SceneItem } from "@/features/scene-card";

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
  // One host adapter for the Discover page: the criteria live in `pageState`
  // and ride in the address; applying one writes both and re-reads.
  const filterModel = filterFromPage(
    {
      criteria: pageState.criteria,
      search: pageState.search,
    },
    FilmListFilterOptions
  );
  // The settings answer the frozen controls' default; the page repaints on
  // its own reads, so a snapshot is enough here.
  const quick = useSceneQuickFilters(pluginSettingsSnapshot() ?? {});
  const filterKit = useSceneFilter({
    endpoint: pageState.sourceEndpoint ?? "",
    filter: filterModel,
    total: props.page?.count ?? 0,
    apply: (next) => pageActions().setFilter?.(next),
    // The page lists one entity's works, so a picker offers that entity's
    // studios, co-performers and tags — native scopes its own pickers the
    // same way, off the filtered result set.
    scope: entityScope(),
    // The lists' own read: the cached tabs read the store, the discover tab
    // walks the source. Neither offers a cache-scope switch here.
  });

  const revision = useDecisionRepaint((state) => state.revision);
  const stateKey = sceneStateKeyOf(filterModel);
  // Project the decisions store onto the page already on screen, so a closed
  // dialog's mark lands at once while the authoritative read runs behind it.
  const items = React.useMemo(() => {
    const states = stateKey ? new Set(stateKey.split(",")) : null;
    return filterItemsBySceneState(
      (props.page?.items ?? []) as SceneItemLike[],
      states
    );
  }, [props.page, stateKey, revision]);
  // The read's window is the pager's number; a stored read synthesises one
  // whose reach is the rows it matched.
  const pager = pagerFromWindow(props.page?.window, perPage);
  const total = pager.total;
  const totalPages = pager.pages;
  const current = Math.min(pageState.page, totalPages);
  const busy = props.loading === true || (props.page === null && !props.error);

  // A page past the end — a stale link, or a filter that shrank the list — is
  // dropped from the address rather than left saying something the list has
  // no rows for. The read follows the corrected number.
  React.useEffect(() => {
    if (props.page && pageState.page > totalPages) {
      pageActions().setPage?.(totalPages);
    }
  }, [props.page, pageState.page, totalPages]);

  const list = useSceneList({
    page: current,
    pages: totalPages,
    perPage,
    total,
    rowsOnPage: items.length,
    jumpPages: pager.jumpPages,
    loading: busy,
    error: props.error ?? null,
    turnTo: (next) => props.onPage(next),
    repaint: () => pageActions().render(),
  });

  const binding = pageListBinding({
    // The ranking tab offers the same menu the trending view does; nothing
    // else in the binding depends on the view.
    view: props.hot ? "trending" : pageState.view,
    perPage,
    onPerPage: (size) => {
      // The pager restarts at page 1; the next render reads it at the new
      // size (the read is keyed by the page size).
      setPageSize(size);
      setPerPageState(size);
      pageActions().setPage?.(1);
    },
    zoom: list.zoom,
    onZoom: list.setZoom,
    // The switch is a criterion either way; the discover tab reads it
    // through the source, the cached tabs through the store.
    quick,
  });
  return (
    <>
      <SceneListView
        {...list.viewProps}
        totalIsApproximate={props.approximate === true}
        approximateTitle={t("sdl.scenes.list.pager.approximate")}
        items={items}
        tags={filterKit.tags}
        sidebar={filterKit.sidebar}
        sidebarOpen={filterKit.sidebarOpen}
        onToggleSidebar={() => filterKit.setSidebarOpen(!filterKit.sidebarOpen)}
        toolbar={
          <ListToolbar
            binding={binding}
            slots={{
              filterButton: filterKit.button,
              sourceSwitch: props.sourceSwitch,
              extra: props.extra,
              status: props.status,
            }}
          />
        }
      >
        <SceneGrid zoom={list.zoom}>
          {items.map((item, index) => (
            <DiscoverSceneCard
              key={`${String((item as { endpoint?: string }).endpoint)}:${String(
                (item as { scene?: { id?: string | number } }).scene?.id ??
                  index
              )}`}
              item={item as unknown as SceneItem}
            />
          ))}
        </SceneGrid>
      </SceneListView>
      {/* Outside the list: the shell drops its children while a read runs or
          the list is empty, and a dialog waiting on that render would open
          late — or never. */}
      {filterKit.dialog}
    </>
  );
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
