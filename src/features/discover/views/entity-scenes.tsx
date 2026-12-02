/**
 * The paged scene list the entity pages end with.
 *
 * The performer page and the studio page show the same thing — one entity's
 * works, filtered by search and sorted by date — so the list and its toolbar
 * live here once. The caller supplies the items and the released-only switch;
 * everything below is the local slice, and the shell (`ui/scene-list`) draws
 * the index, the pager and the dialog's page edges.
 *
 * The page number is the shell's, not this component's: it rides in the
 * address (`?p=`) with the other page-layer choices, so writing the address
 * from elsewhere cannot drop it, and back/forward move the list.
 */
import type { SceneStateFilter } from "@/config/scene-state";
import { defaultDirFor, sortOptions, type SortKey } from "@/config/sort";
import { markedAt } from "@/stores/decisions";
import { t } from "@/lib/i18n";
import { flushSyncWork, React } from "@/ui/react";
import { pageActions } from "../context";
import { dpPrefs, pageState, toNum } from "../state";
import { sortItems } from "../ui/dom";
import { FilteredToolbar } from "@/ui/scene-list/toolbar";
import { useSceneFilter } from "@/ui/scene-filter";
import { filterFromPage } from "@/ui/scene-filter/host";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import { SceneGrid, SceneListView } from "@/ui/scene-list";
import { registerListPager } from "@/ui/scene-list/pager";
import { DiscoverSceneCard, type SceneItem } from "../render/scene-cards";

export interface SceneItemLike {
  endpoint: string;
  scene: {
    id: string | number;
    release_date?: string | null;
    title?: string | null;
    code?: string | null;
    details?: string | null;
    studio?: { name?: string | null } | null;
    performers?: Array<{
      performer?: { name?: string | null } | null;
    } | null> | null;
    tags?: Array<{ name?: string | null } | null> | null;
  };
  [key: string]: unknown;
}

/** The paginated scene list both entity pages end with. */
export function FilterScenes(props: {
  items: SceneItemLike[];
  /** The entity's read is in flight: the shell draws its loading panel. */
  loading?: boolean;
  /** Why the read failed, in words; the shell draws the error panel. */
  error?: string | null;
  releasedOnly: boolean;
  onReleasedOnly(releasedOnly: boolean): void;
  sceneState: SceneStateFilter;
  onSceneState(next: SceneStateFilter): void;
  /** A page-specific control, beside the shared ones. */
  extra?: unknown;
  /** The entity's source switch, drawn after the page size. */
  sourceSwitch?: unknown;
}): unknown {
  const [perPage, setPerPage] = React.useState(() =>
    toNum(dpPrefs().perPage, 40)
  );
  const [zoom, setZoom] = React.useState(1);
  const page = pageState.page;
  // The page layers (config/sort, config/search): the entity pages are local
  // lists, and their rows already carry the server's search.
  const choice = { key: pageState.sortKey, dir: pageState.sortDir };
  // One host adapter for the Discover page: the criteria live in `pageState`
  // and ride in the address; applying one writes both and re-reads.
  const filterModel = filterFromPage(
    {
      criteria: pageState.criteria,
      search: pageState.search,
      perPage,
      sort: pageState.sortKey,
    },
    FilmListFilterOptions
  );
  const filterKit = useSceneFilter({
    endpoint: pageState.sourceEndpoint ?? "",
    filter: filterModel,
    total: props.items.length,
    apply: (next) => pageActions().setFilter?.(next),
    // The page lists one entity's works, so a picker offers that entity's
    // studios, co-performers and tags — native scopes its own pickers the
    // same way, off the filtered result set.
    scope: entityScope(),
    // The window and the state are criteria here too: the toolbar's two
    // buttons, the dialog and the sidebar edit the same entries.
    withSceneSets: true,
    // These rows are the catalog's local read; there is no source to ask, so
    // the cache scope is not a choice (the toolbar switch says so).
    hideCache: true,
  });

  // The scene dialog's page edges. The shared shell registers them; a
  // performer page can mount this list twice (one per tab), so `owns`
  // compares the card's item with this list's own — the dialog then turns the
  // page it belongs to.
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  const itemsRef = React.useRef(props.items);
  itemsRef.current = props.items;

  const all = sortItems(props.items, choice, (item) =>
    markedAt(
      String((item as { endpoint?: string }).endpoint ?? ""),
      String((item as { scene?: { id?: string | number } }).scene?.id ?? "")
    )
  );
  const totalPages = Math.max(1, Math.ceil(all.length / perPage));
  const current = Math.min(page, totalPages);
  const start = (current - 1) * perPage;
  const slice = all.slice(start, start + perPage);

  // A page past the list's end — a stale link, or a filter that shrank the
  // list — is dropped from the address rather than left there saying
  // something the list cannot show.
  React.useEffect(() => {
    if (page > totalPages) pageActions().setPage?.(totalPages);
  }, [page, totalPages]);

  const goTo = (next: number): void => {
    // The dialog's page turn reads the new cards as soon as this returns.
    flushSyncWork(() => pageActions().setPage?.(next));
  };

  const turn = {
    canTurn: (next: number) => next >= 1 && next <= totalPages,
    turnTo: goTo,
    owns: (anchor: Element | null) => {
      const item = (anchor as { __sdlItem?: unknown } | null)?.__sdlItem;
      return !!item && itemsRef.current.some((entry) => entry === item);
    },
  };

  return (
    <SceneListView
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
          onReshuffleSort={() => pageActions().setSort?.("random", choice.dir)}
          sortDirection={choice.dir}
          onSortDirection={(direction) =>
            pageActions().setSort?.(choice.key, direction)
          }
          perPage={perPage}
          onPerPage={(size) => {
            setPerPage(size);
            goTo(1);
          }}
          zoom={zoom}
          onZoom={setZoom}
          // These rows are the catalog's local read (see `useEntityWorks`):
          // the list never asks a source, so the switch is a statement.
          cacheOnlyLocked
          releasedOnly={props.releasedOnly}
          onReleasedOnly={props.onReleasedOnly}
          sceneState={props.sceneState}
          onSceneState={props.onSceneState}
          extra={props.extra}
          sourceSwitch={props.sourceSwitch}
        />
      }
      page={current}
      perPage={perPage}
      total={all.length}
      rowsOnPage={slice.length}
      loading={props.loading === true}
      error={props.error ?? null}
      // An entity with nothing in the list says so, like the Discover lists.
      empty={t("dp.state.empty")}
      onPage={goTo}
      gridRef={gridRef}
      turn={turn}
      registerPager={registerListPager}
    >
      <SceneGrid
        zoom={zoom}
        className="sdl-native-grid"
        gridRef={(element) => {
          gridRef.current = element;
        }}
      >
        {slice.map((item, index) => (
          <DiscoverSceneCard
            key={`${String((item as { endpoint?: string }).endpoint)}:${String(
              (item as { scene?: { id?: string | number } }).scene?.id ?? index
            )}`}
            item={item as unknown as SceneItem}
          />
        ))}
      </SceneGrid>
      {filterKit.dialog}
    </SceneListView>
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
