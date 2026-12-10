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
import type { SceneStateFilter } from "@/config/scene-state";
import {
  sceneLibraryIncluded,
  releasedOnlyOf,
  sceneFilterValues,
  sceneStateOf,
} from "@/config/list-preferences";
import { defaultSortDir, sortOptions, type SortKey } from "@/config/sort";
import { React } from "@/ui/react";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { t } from "@/lib/i18n";
import { pageActions } from "@/features/core/context";
import { pageSize, pageState, setPageSize } from "@/features/core/state";
import { FilteredToolbar } from "@/ui/scene-list/filtered-toolbar";
import { setIncludeOwned } from "@/features/filter/criteria";
import { criteriaSeeded } from "@/features/filter/scene-criteria";
import {
  ownedShape,
  releasedShape,
  sceneStateShape,
  useQuickValue,
} from "@/features/filter/quick";
import { useSceneFilter } from "@/features/filter";
import { filterFromPage } from "@/features/filter/host";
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
  onReleasedOnly(releasedOnly: boolean): void;
  onSceneState(next: SceneStateFilter): void;
  /** The entity's source switch, drawn after the page size. */
  sourceSwitch?: unknown;
  /** A surface-specific control, e.g. the discover tab's scan menu. */
  extra?: unknown;
  /** The total is a reach, not a confirmed count: draw it as `?`. */
  approximate?: boolean;
  /** The quiet note at the right: how many rows, when the head was read. */
  status?: unknown;
}): unknown {
  const [perPage, setPerPageState] = React.useState(() => pageSize());
  const choice = { key: pageState.sortKey, dir: pageState.sortDir };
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
  const settings = pluginSettingsSnapshot() ?? {};
  const defaults = sceneFilterValues(settings);
  const seeded = criteriaSeeded(pageState.criteria, window.location.search);
  // The quick controls draw one value each; a criterion the dialog has in a
  // shape they cannot draw freezes them until a press writes the shown value.
  const stateDefault = sceneStateOf(defaults.states) ?? "normal";
  const released = useQuickValue(
    releasedShape(filterModel),
    releasedOnlyOf(defaults.released)
  );
  const stateQuick = useQuickValue(
    sceneStateShape(filterModel, stateDefault, seeded),
    stateDefault
  );
  const owned = useQuickValue(
    ownedShape(filterModel),
    sceneLibraryIncluded(defaults.library)
  );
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

  const items = (props.page?.items ?? []) as unknown as SceneItemLike[];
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
          <FilteredToolbar
            filterButton={filterKit.button}
            search={pageState.search}
            onSearch={(value) => pageActions().setSearch?.(value)}
            sortBy={choice.key}
            sortOptions={sortOptions(pageState.view)}
            onSortBy={(key) => {
              const next = key as SortKey;
              pageActions().setSort?.(next, defaultSortDir(next));
            }}
            onReshuffleSort={() =>
              pageActions().setSort?.("random", choice.dir)
            }
            sortDirection={choice.dir}
            onSortDirection={(direction) =>
              pageActions().setSort?.(choice.key, direction)
            }
            perPage={perPage}
            onPerPage={(size) => {
              // The pager restarts at page 1; the next render reads it at the
              // new size (the read is keyed by the page size).
              setPageSize(size);
              setPerPageState(size);
              pageActions().setPage?.(1);
            }}
            zoom={list.zoom}
            onZoom={list.setZoom}
            // The switch is a criterion either way; the discover tab reads it
            // through the source, the cached tabs through the store.
            releasedOnly={released.value}
            releasedFrozen={released.frozen}
            onReleasedOnly={props.onReleasedOnly}
            includeOwned={owned.value}
            includeOwnedFrozen={owned.frozen}
            onIncludeOwned={(on) =>
              pageActions().setFilter?.(setIncludeOwned(filterModel, on))
            }
            sceneState={stateQuick.value ?? undefined}
            sceneStateFrozen={stateQuick.frozen}
            onSceneState={props.onSceneState}
            sourceSwitch={props.sourceSwitch}
            extra={props.extra}
            status={props.status}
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
