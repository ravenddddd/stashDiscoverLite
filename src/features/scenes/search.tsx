/**
 * The search mode's body: one submitted term, one source query, one window.
 *
 * The Discover page's lists only ever show what Sync crawled, so a scene whose
 * performer nobody subscribed to is invisible to them. This mode asks the
 * source with `queryScenes`, filtering by either the scene code or the title
 * as the switch beside the box says, and keeps at most 100 rows.
 *
 * That window is stored, so everything after the term is the same store read
 * as every other list: the filter dialog, the sort and the pager range over
 * the window, and only a submitted term or a field switch asks the source
 * again.
 */
import { Button, ButtonGroup } from "@/native/stash";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { SEARCH_BY, type SearchBy } from "@/config/search";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { useSceneList } from "@/ui/scene-list/use-scene-list";
import { SceneGrid, SceneListView } from "@/ui/scene-list/view";
import { pageActions } from "@/features/core/context";
import { useSceneQuickFilters } from "@/features/core/list-binding";
import { useSceneStateFilteredItems } from "@/features/filter/decision-visibility";
import type { SourceSearchResult } from "./data";
import {
  DiscoverSceneCard,
  sceneCardKey,
  type SceneItem,
} from "@/features/scene-card";
import {
  MAX_STREAM_PAGE_SIZE,
  setPageDataset,
  usePageSize,
  usePageStore,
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

function searchFieldLabel(field: SearchBy): string {
  return t(field === "code" ? "native.scene_code" : "native.title");
}

function SearchFieldSwitch(props: { by: SearchBy; draft: string }): unknown {
  return (
    <ButtonGroup
      className="sdl-search-by"
      role="group"
      aria-label={t("sdl.scenes.search.by")}
    >
      {SEARCH_BY.map((field) => (
        <Button
          key={field}
          variant={props.by === field ? "primary" : "secondary"}
          aria-pressed={props.by === field}
          onClick={() => pageActions().setSearchBy?.(field, props.draft)}
        >
          {searchFieldLabel(field)}
        </Button>
      ))}
    </ButtonGroup>
  );
}

export function SearchPane(props: {
  /** The mode row, which stays on screen whatever the list is doing. */
  modeTabs: unknown;
}): unknown {
  const entry = usePageStore((state) => state.datasets.search);
  const data = entry?.data as SourceSearchResult | undefined;
  const error = entry?.error;
  const search = usePageStore((state) => state.query.search);
  const searchBy = usePageStore((state) => state.query.searchBy);
  const page = usePageStore((state) => state.query.page);
  const sourceEndpoint = usePageStore(
    (state) => state.navigation.sourceEndpoint
  );
  // A term with no answer yet is a read in flight: the first search starts
  // from no data at all, and the store only repaints a cold read when its
  // answer lands. The prompt (no term) is not a wait.
  const busy = entry?.loading === true || (!!search && !data && !error);
  // The toolbar's quick controls draw one value each; the dialog above them
  // edits the same criteria, so there is one filter with three ways into it.
  // The term belongs to the same model: applying a filter writes the model
  // back to the page, and a model without it would clear the search box.
  const quick = useSceneQuickFilters(pluginSettingsSnapshot() ?? {});

  const perPage = Math.min(usePageSize(), MAX_STREAM_PAGE_SIZE);
  const rows = useSceneStateFilteredItems(
    data?.items as unknown as SceneItem[] | undefined,
    quick.model
  );
  const count = data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(count / perPage));
  // The page is the address's, so it moves through the action, not the module
  // store during render; the render itself draws the page it will settle on.
  const currentPage = page > totalPages ? 1 : page;
  React.useEffect(() => {
    if (page > totalPages) pageActions().setPage?.(1);
  }, [page, totalPages]);
  const summary = data
    ? summaryText(
        data.source.name || data.source.host,
        data.sourceTotal,
        data.fetched
      )
    : "";

  // A re-read blanks `data` while it runs; the pickers must keep the source
  // they were last scoped to instead of falling back to "" (every source).
  const resolvedEndpoint = data?.source?.endpoint ?? sourceEndpoint ?? "";
  const endpointRef = React.useRef("");
  if (resolvedEndpoint) endpointRef.current = resolvedEndpoint;
  const endpoint = resolvedEndpoint || endpointRef.current;
  const filterKit = useSceneFilter({
    endpoint,
    filter: quick.model,
    total: count,
    apply: (next) => pageActions().setFilter?.(next),
    // The window is this list's own row set: the sections offer the studios,
    // performers and tags of the rows it found, as every feed does, instead of
    // the whole catalog.
    // The window timestamp makes the scope key change when a fresh answer lands.
    scope: data
      ? {
          search_term: data.query,
          search_by: data.by,
          search_window_at: data.windowAt,
        }
      : { search_term: search, search_by: searchBy },
  });

  // The rows on screen belong to the offset they were read for. A page reset
  // that came from elsewhere — re-selecting the tab, Back/Forward, a page
  // past the end — moves the number without a read; the pane reads the page
  // it now draws instead of painting the old rows under the new number.
  React.useEffect(() => {
    if (!data || !search) return;
    if (data.offset === (currentPage - 1) * perPage) return;
    if (entry?.loading) return;
    void pageActions().loadDataset?.("search");
  }, [data, currentPage, perPage, search, entry?.loading]);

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
  });

  const toolbar = (
    <SceneToolbar
      view="search"
      // Nothing to filter before a term has been asked.
      filterButton={search ? filterKit.button : undefined}
      perPage={perPage}
      zoom={list.zoom}
      onZoom={list.setZoom}
      status={summary}
      manual
      onSubmit={(value) => pageActions().submitSearch?.(value)}
      searchSwitch={(draft) => (
        <SearchFieldSwitch by={searchBy} draft={draft} />
      )}
      quick={quick}
    />
  );

  const retry = (): void => {
    setPageDataset("search", { error: undefined });
    void pageActions().loadDataset?.("search", true);
  };

  let body: unknown;
  if (!search) {
    body = (
      <StatePanel
        kind="empty"
        message={t("sdl.scenes.search.prompt", {
          field: searchFieldLabel(searchBy).toLowerCase(),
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
        sidebar={search ? filterKit.sidebar : undefined}
        sidebarOpen={filterKit.sidebarOpen}
        onToggleSidebar={() => filterKit.setSidebarOpen(!filterKit.sidebarOpen)}
        toolbar={toolbar}
        onRetry={retry}
      >
        {body}
      </SceneListView>
      {search ? filterKit.dialog : null}
    </>
  );
}
