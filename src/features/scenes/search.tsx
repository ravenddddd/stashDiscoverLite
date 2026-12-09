// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The search mode's body: one submitted term, one source request, one window.
 *
 * The Discover page's lists only ever show what Sync crawled, so a scene whose
 * performer nobody subscribed to is invisible to them. This mode asks the
 * source's own full-text search instead (`searchScenes`): title, code, date,
 * performers and studio all match the same term, and the answer is a
 * relevance-ordered window of at most 100 rows.
 *
 * That window is stored, so everything after the term is the same store read
 * as every other list: the filter dialog, the sort and the pager range over
 * the window, and only a submitted term asks the source again.
 */
import {
  defaultIncludeUpcoming,
  defaultSceneState,
  effectiveShowOwned,
} from "@/config/list-preferences";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { defaultDirFor, sortOptions, type SortKey } from "@/config/sort";
import { t, tn } from "@/lib/i18n";
import { FilteredToolbar } from "@/ui/scene-list/toolbar";
import { React } from "@/ui/react";
import { SceneGrid, SceneListView, useSceneList } from "@/ui/scene-list";
import { pageActions } from "@/features/discover/context";
import { setIncludeOwned } from "@/features/filter/criteria";
import { filterFromPage } from "@/features/filter/host";
import {
  ownedShape,
  releasedShape,
  sceneStateShape,
  useQuickValue,
} from "@/features/filter/quick";
import { criteriaSeeded } from "@/features/filter/scene-criteria";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import type { SourceSearchResult } from "./data";
import {
  DiscoverSceneCard,
  sceneCardKey,
  type SceneItem,
} from "@/features/scene-card";
import {
  MAX_STREAM_PAGE_SIZE,
  pageSize,
  pageState as state,
  setPageSize,
} from "@/features/discover/state";
import { SceneSourceSwitch } from "@/features/discover/ui/scene-source-switch";
import { errText } from "@/lib/errors";
import { StatePanel } from "@/ui/scene-list/state";
import { useSceneFilter } from "@/features/filter";

/** "JavStash has N" — the window and filter counts were noise. */
function summaryText(source: string, total: number, fetched: number): string {
  if (!fetched) return "";
  return t("sdl.scenes.search.total", { source, n: total || fetched });
}

export function SearchPane(props: {
  /** The mode row, which stays on screen whatever the list is doing. */
  modeTabs: unknown;
}): unknown {
  const data = state.d.search as SourceSearchResult | undefined;
  const error = state.err.search;
  // A term with no answer yet is a read in flight: the first search starts
  // from no data at all, and the store only repaints a cold read when its
  // answer lands. The prompt (no term) is not a wait.
  const busy =
    state.loading.search === true || (!!state.search && !data && !error);
  // The toolbar's quick controls draw one value each; the dialog above them
  // edits the same criteria, so there is one filter with three ways into it.
  // The term belongs to the same model: applying a filter writes the model
  // back to the page, and a model without it would clear the search box.
  const filterModel = filterFromPage(
    { criteria: state.criteria, search: state.search },
    FilmListFilterOptions
  );
  const settings = pluginSettingsSnapshot() ?? {};
  const seeded = criteriaSeeded(state.criteria, window.location.search);
  const released = useQuickValue(
    releasedShape(filterModel),
    !defaultIncludeUpcoming(settings)
  );
  const stateQuick = useQuickValue(
    sceneStateShape(filterModel, defaultSceneState(settings), seeded),
    defaultSceneState(settings)
  );
  const owned = useQuickValue(
    ownedShape(filterModel),
    effectiveShowOwned(settings)
  );

  const perPage = Math.min(pageSize(), MAX_STREAM_PAGE_SIZE);
  const choice = { key: state.sortKey, dir: state.sortDir };
  const rows = (data?.items ?? []) as unknown as SceneItem[];
  const count = data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(count / perPage));
  // The page is the address's, so it moves through the action, not the module
  // store during render; the render itself draws the page it will settle on.
  const currentPage = state.page > totalPages ? 1 : state.page;
  React.useEffect(() => {
    if (state.page > totalPages) pageActions().setPage?.(1);
  }, [state.page, totalPages]);
  const summary = data
    ? summaryText(
        data.source.name || data.source.host,
        data.sourceTotal,
        data.fetched
      )
    : "";

  // A re-read blanks `data` while it runs; the pickers must keep the source
  // they were last scoped to instead of falling back to "" (every source).
  const resolvedEndpoint = data?.source?.endpoint ?? state.sourceEndpoint ?? "";
  const endpointRef = React.useRef("");
  if (resolvedEndpoint) endpointRef.current = resolvedEndpoint;
  const endpoint = resolvedEndpoint || endpointRef.current;
  const filterKit = useSceneFilter({
    endpoint,
    filter: filterModel,
    total: count,
    apply: (next) => pageActions().setFilter?.(next),
    // The window is this list's own row set: the sections offer the studios,
    // performers and tags of the rows it found, as every feed does, instead of
    // the whole catalog.
    scope: { search_term: state.search },
  });

  // A filter, sort or page turn reads the stored window; only the submitted
  // term (the view's own effect) asks the source again.
  const reread = (): Promise<void> =>
    pageActions().loadDataset?.("search") ?? Promise.resolve();

  // The rows on screen belong to the offset they were read for. A page reset
  // that came from elsewhere — re-selecting the tab, Back/Forward, a page
  // past the end — moves the number without a read; the pane reads the page
  // it now draws instead of painting the old rows under the new number.
  React.useEffect(() => {
    if (!data || !state.search) return;
    if (data.offset === (currentPage - 1) * perPage) return;
    if (state.loading.search) return;
    void pageActions().loadDataset?.("search");
  }, [data, currentPage, perPage, state.search]);

  const list = useSceneList({
    page: currentPage,
    pages: totalPages,
    perPage,
    total: count,
    rowsOnPage: rows.length,
    loading: busy,
    error: error ? errText(error) : null,
    turnTo: (next) => {
      pageActions().setPage?.(next);
      state.page = next;
      return reread();
    },
    repaint: () => pageActions().render(),
  });

  const toolbar = (
    <FilteredToolbar
      search={state.search}
      onSearch={() => undefined}
      manual
      onSubmit={(value) => pageActions().submitSearch?.(value)}
      // Nothing to filter before a term has been asked.
      filterButton={state.search ? filterKit.button : undefined}
      sortBy={choice.key}
      sortOptions={sortOptions("search")}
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
        setPageSize(size);
        state.page = 1;
        pageActions().render();
        void reread();
      }}
      zoom={list.zoom}
      onZoom={list.setZoom}
      // The window is narrowed by the same criteria the other lists use: the
      // release window, the reader's decisions and the library half.
      showReleased
      releasedOnly={released.value}
      releasedFrozen={released.frozen}
      onReleasedOnly={(on) => pageActions().setIncludeUpcoming?.(!on)}
      includeOwned={owned.value}
      includeOwnedFrozen={owned.frozen}
      onIncludeOwned={(on) =>
        pageActions().setFilter?.(setIncludeOwned(filterModel, on))
      }
      sceneState={stateQuick.value ?? undefined}
      sceneStateFrozen={stateQuick.frozen}
      onSceneState={(next) => pageActions().setSceneState?.(next)}
      status={summary}
      sourceSwitch={<SceneSourceSwitch />}
    />
  );

  const retry = (): void => {
    delete state.err.search;
    void pageActions().loadDataset?.("search", true);
  };

  let body: unknown;
  if (!state.search) {
    body = (
      <StatePanel
        kind="empty"
        message={t("sdl.scenes.search.prompt", {
          title: tn("title"),
          code: tn("scene_code"),
          performer: tn("performer"),
          studio: tn("studio"),
        })}
      />
    );
  } else if (data && count === 0 && !busy) {
    body = <StatePanel kind="empty" message={t("sdl.scenes.search.noMatch")} />;
  } else {
    body = (
      <SceneGrid zoom={list.zoom}>
        {rows.map((item, index) => (
          <DiscoverSceneCard key={sceneCardKey(item, index)} item={item} />
        ))}
      </SceneGrid>
    );
  }

  return (
    <>
      {props.modeTabs}
      <SceneListView
        {...list.viewProps}
        items={rows}
        tags={filterKit.tags}
        sidebar={state.search ? filterKit.sidebar : undefined}
        sidebarOpen={filterKit.sidebarOpen}
        onToggleSidebar={() => filterKit.setSidebarOpen(!filterKit.sidebarOpen)}
        toolbar={toolbar}
        onRetry={retry}
      >
        {body}
      </SceneListView>
      {state.search ? filterKit.dialog : null}
    </>
  );
}
