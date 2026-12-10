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
  sceneLibraryIncluded,
  releasedOnlyOf,
  sceneFilterValues,
  sceneStateOf,
} from "@/config/list-preferences";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { t, tn } from "@/lib/i18n";
import { React } from "@/ui/react";
import { useSceneList } from "@/ui/scene-list/use-scene-list";
import { SceneGrid, SceneListView } from "@/ui/scene-list/view";
import { pageActions } from "@/features/core/context";
import { setIncludeOwned } from "@/features/filter/criteria";
import { filterFromPage } from "@/features/filter/host";
import {
  ownedShape,
  releasedShape,
  sceneStateShape,
  useQuickValue,
} from "@/features/filter/quick";
import { criteriaSeeded } from "@/features/filter/scene-criteria";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import type { SourceSearchResult } from "./data";
import {
  DiscoverSceneCard,
  sceneCardKey,
  type SceneItem,
} from "@/features/scene-card";
import {
  MAX_STREAM_PAGE_SIZE,
  pageSize,
  pageState,
} from "@/features/core/state";
import { errText } from "@/lib/failure-text";
import { StatePanel } from "@/ui/scene-list/state-panel";
import { useSceneFilter } from "@/features/filter";
import { SceneToolbar } from "./toolbar";

/** "JavStash has N" — the window and filter counts were noise. */
function summaryText(source: string, total: number, fetched: number): string {
  if (!fetched) return "";
  return t("sdl.scenes.search.total", { source, n: total || fetched });
}

export function SearchPane(props: {
  /** The mode row, which stays on screen whatever the list is doing. */
  modeTabs: unknown;
}): unknown {
  const data = pageState.d.search as SourceSearchResult | undefined;
  const error = pageState.err.search;
  // A term with no answer yet is a read in flight: the first search starts
  // from no data at all, and the store only repaints a cold read when its
  // answer lands. The prompt (no term) is not a wait.
  const busy =
    pageState.loading.search === true ||
    (!!pageState.search && !data && !error);
  // The toolbar's quick controls draw one value each; the dialog above them
  // edits the same criteria, so there is one filter with three ways into it.
  // The term belongs to the same model: applying a filter writes the model
  // back to the page, and a model without it would clear the search box.
  const filterModel = filterFromPage(
    { criteria: pageState.criteria, search: pageState.search },
    FilmListFilterOptions
  );
  const settings = pluginSettingsSnapshot() ?? {};
  const defaults = sceneFilterValues(settings);
  const seeded = criteriaSeeded(pageState.criteria, window.location.search);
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

  const perPage = Math.min(pageSize(), MAX_STREAM_PAGE_SIZE);
  const rows = (data?.items ?? []) as unknown as SceneItem[];
  const count = data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(count / perPage));
  // The page is the address's, so it moves through the action, not the module
  // store during render; the render itself draws the page it will settle on.
  const currentPage = pageState.page > totalPages ? 1 : pageState.page;
  React.useEffect(() => {
    if (pageState.page > totalPages) pageActions().setPage?.(1);
  }, [pageState.page, totalPages]);
  const summary = data
    ? summaryText(
        data.source.name || data.source.host,
        data.sourceTotal,
        data.fetched
      )
    : "";

  // A re-read blanks `data` while it runs; the pickers must keep the source
  // they were last scoped to instead of falling back to "" (every source).
  const resolvedEndpoint =
    data?.source?.endpoint ?? pageState.sourceEndpoint ?? "";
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
    scope: { search_term: pageState.search },
  });

  // The rows on screen belong to the offset they were read for. A page reset
  // that came from elsewhere — re-selecting the tab, Back/Forward, a page
  // past the end — moves the number without a read; the pane reads the page
  // it now draws instead of painting the old rows under the new number.
  React.useEffect(() => {
    if (!data || !pageState.search) return;
    if (data.offset === (currentPage - 1) * perPage) return;
    if (pageState.loading.search) return;
    void pageActions().loadDataset?.("search");
  }, [data, currentPage, perPage, pageState.search]);

  const list = useSceneList({
    page: currentPage,
    pages: totalPages,
    perPage,
    total: count,
    rowsOnPage: rows.length,
    loading: busy,
    error: error ? errText(error) : null,
    turnTo: (next) =>
      pageActions().turnDataset?.("search", next) ?? Promise.resolve(),
    repaint: () => pageActions().render(),
  });

  const toolbar = (
    <SceneToolbar
      view="search"
      // Nothing to filter before a term has been asked.
      filterButton={pageState.search ? filterKit.button : undefined}
      perPage={perPage}
      zoom={list.zoom}
      onZoom={list.setZoom}
      status={summary}
      manual
      onSubmit={(value) => pageActions().submitSearch?.(value)}
      released={released}
      owned={owned}
      sceneState={stateQuick}
      onReleasedOnly={(on) => pageActions().setIncludeUpcoming?.(!on)}
      onIncludeOwned={(on) =>
        pageActions().setFilter?.(setIncludeOwned(filterModel, on))
      }
      onSceneState={(next) => pageActions().setSceneState?.(next)}
    />
  );

  const retry = (): void => {
    delete pageState.err.search;
    void pageActions().loadDataset?.("search", true);
  };

  let body: unknown;
  if (!pageState.search) {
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
        sidebar={pageState.search ? filterKit.sidebar : undefined}
        sidebarOpen={filterKit.sidebarOpen}
        onToggleSidebar={() => filterKit.setSidebarOpen(!filterKit.sidebarOpen)}
        toolbar={toolbar}
        onRetry={retry}
      >
        {body}
      </SceneListView>
      {pageState.search ? filterKit.dialog : null}
    </>
  );
}
