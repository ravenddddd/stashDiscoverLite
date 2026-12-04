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
import { defaultDirFor, sortOptions, type SortKey } from "@/config/sort";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { pageSize, pageState, setPageSize } from "../state";
import { FilteredToolbar } from "@/ui/scene-list/toolbar";
import { includeOwnedOf, setIncludeOwned } from "@/features/filter/criteria";
import { useSceneFilter } from "@/features/filter";
import { filterFromPage } from "@/features/filter/host";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import { SceneGrid, SceneListView, useSceneList } from "@/ui/scene-list";
import { pageReach } from "@/ui/scene-list/reach";
import { DiscoverSceneCard, type SceneItem } from "../render/scene-cards";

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
  releasedOnly: boolean;
  onReleasedOnly(releasedOnly: boolean): void;
  /** Null when the list applies no state filter (the toolbar then hides it). */
  sceneState: SceneStateFilter | null;
  onSceneState(next: SceneStateFilter): void;
  /** A page-specific control, beside the shared ones. */
  extra?: unknown;
  /** The entity's source switch, drawn after the page size. */
  sourceSwitch?: unknown;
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
  const filterKit = useSceneFilter({
    endpoint: pageState.sourceEndpoint ?? "",
    filter: filterModel,
    total: props.page?.count ?? 0,
    apply: (next) => pageActions().setFilter?.(next),
    // The page lists one entity's works, so a picker offers that entity's
    // studios, co-performers and tags — native scopes its own pickers the
    // same way, off the filtered result set.
    scope: entityScope(),
    // The window and the state are criteria here too: the toolbar's two
    // buttons, the dialog and the sidebar edit the same entries.
    withSceneSets: true,
    // These rows are the catalog's stored read; there is no source to ask, so
    // the cache scope is not a choice (the toolbar switch says so).
    hideCache: true,
  });

  const items = (props.page?.items ?? []) as unknown as SceneItemLike[];
  // The stored read answers the whole filtered list: its count is the reach,
  // and the pager cannot promise more than that.
  const reach = pageReach({
    matched: props.page?.count ?? 0,
    whole: true,
    perPage,
  });
  const totalPages = reach.pages;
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

  // A performer page can mount this list once per tab, so `owns` compares the
  // card's item with this list's own — the dialog then turns the page it
  // belongs to.
  const itemsRef = React.useRef(items);
  itemsRef.current = items;
  const list = useSceneList({
    page: current,
    pages: totalPages,
    perPage,
    total: reach.total,
    rowsOnPage: items.length,
    jumpPages: reach.jumpPages,
    loading: busy,
    error: props.error ?? null,
    empty: t("dp.state.empty"),
    turnTo: (next) => props.onPage(next),
    repaint: () => pageActions().render(),
    owns: (anchor) => {
      const item = (anchor as { __sdlItem?: unknown } | null)?.__sdlItem;
      return !!item && itemsRef.current.some((entry) => entry === item);
    },
  });

  return (
    <>
      <SceneListView
        {...list.viewProps}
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
              pageActions().setSort?.(next, defaultDirFor(next));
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
            // These rows are the catalog's stored read: the list never asks a
            // source, so the switch is a statement.
            cacheOnlyLocked
            releasedOnly={props.releasedOnly}
            onReleasedOnly={props.onReleasedOnly}
            includeOwned={includeOwnedOf(filterModel)}
            onIncludeOwned={(on) =>
              pageActions().setFilter?.(setIncludeOwned(filterModel, on))
            }
            sceneState={props.sceneState ?? undefined}
            onSceneState={props.onSceneState}
            extra={props.extra}
            sourceSwitch={props.sourceSwitch}
          />
        }
      >
        <SceneGrid
          zoom={list.zoom}
          className="sdl-native-grid"
          gridRef={(element) => {
            list.gridRef.current = element;
          }}
        >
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
  if (state.perfId) return { performer: state.perfId, missing_only: true };
  if (state.studioId) return { studio: state.studioId, missing_only: true };
  if (state.tagId) return { tag: state.tagId, missing_only: true };
  return undefined;
}
