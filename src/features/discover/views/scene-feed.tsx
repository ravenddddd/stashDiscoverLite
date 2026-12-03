/**
 * The scene-feed pages: Subscribed (the subscriptions' window), Newest (the
 * source's own newest list) and Trending.
 *
 * They share their shape: the injected tab's toolbar, index line, grid and
 * sticky footer pager (see `src/ui/scene-list`). What differs is where the
 * items come from. The sort is the page layer (config/sort): the newest feed
 * and the ranking can be served by the source in their own order, while every
 * other key reads stored rows and makes the list cache-only.
 *
 * Studio releases used to be a third feed page. It duplicated the Discover tab
 * on a local studio page — same question ("which of this studio's scenes am I
 * missing?"), different window — so it now lives only on the studio page.
 */
import { readPluginSettings } from "@/config/plugin-settings";
import { cacheOnlyForced, effectiveCacheOnly } from "@/config/cache-preference";
import { effectiveIncludeUpcoming } from "@/config/released-preference";
import {
  effectiveSceneState,
  type SceneStateFilter,
} from "@/config/scene-state";
import {
  defaultDirFor,
  sortNeedsCache,
  sortOptions,
  type SortKey,
} from "@/config/sort";
import { searchNeedsCache } from "@/config/search";
import { markedAt } from "@/stores/decisions";
import { listNoteText } from "@/ui/list-note";
import { t } from "@/lib/i18n";
import { flushSyncWork, React } from "@/ui/react";
import { Button, faRotate, Icon } from "@/native/stash";
import { pageActions } from "../context";
import { DiscoverSceneCard, type SceneItem } from "../render/scene-cards";
import { SCENE_MODES } from "./nav";
import {
  dpSetPrefs,
  MAX_STREAM_PAGE_SIZE,
  pageSize,
  pageState as state,
} from "../state";
import { sortItems } from "../ui/dom";
import { errText } from "../ui/status";
import { FilteredToolbar } from "@/ui/scene-list/toolbar";
import { useSceneFilter } from "@/ui/scene-filter";
import { pageState } from "@/features/discover/state";
import {
  criteriaFromSearch,
  filterFromPage,
  filterNeedsCache,
} from "@/ui/scene-filter/host";
import { FilmListFilterOptions } from "@/native/filter/scene-options";
import {
  cachedOnlyOf,
  releasedValuesOf,
  sceneStateValuesOf,
  setCachedOnly,
  setReleasedValues,
  setSceneStateValues,
} from "@/ui/scene-filter/criteria";
import { SceneGrid, SceneListView } from "@/ui/scene-list";
import { registerListPager } from "@/ui/scene-list/pager";
import {
  STREAM_MAX_STORED,
  streamExtent,
  type TrendingResult,
} from "../data/datasets";
import { SceneSourceSwitch } from "../ui/scene-source-switch";
import { Tabs } from "../ui/tabs";
import { SearchPane } from "./search-pane";

interface SceneFeedData {
  latest?: unknown[];
  items?: unknown[];
  fetchedAt?: number;
  /** The stream head's confirmation, from the server (not the read time). */
  confirmedAt?: number;
  complete?: boolean;
  /** A wanted/ignored view, answered wholly from the store. */
  exhaustive?: boolean;
  /** Rows the stored source pages hold (the newest view's window). */
  stored?: number;
}

interface SceneFeedConfig {
  key: string;
  items(data: SceneFeedData): unknown[];
}

/** The feed configurations; the chrome uses the titles. */
export const SCENE_FEEDS: Record<string, SceneFeedConfig> = {
  subscribed: {
    key: "subscribed",
    items: (data) => data.latest || [],
  },
  newest: {
    key: "newest",
    items: (data) => data.items || [],
  },
  trending: {
    key: "trending",
    items: (data) => data.items || [],
  },
  cached: {
    key: "cached",
    items: (data) => data.items || [],
  },
  // Read on submit, not on open; `SearchPane` owns the body.
  search: {
    key: "search",
    items: (data) => data.items || [],
  },
};

/**
 * What the list can answer, and when its head was last read.
 *
 * The rows the stored source pages hold, and the age of the stream's refresh
 * interval — not the background sync's, which the settings page reports and
 * which says nothing about the list on screen. Drawn at the right of the
 * toolbar row.
 */
export function streamNoteText(
  data: { confirmedAt?: number },
  extent: { cached: number } | null,
  phase?: "refreshing" | "failed"
): string {
  if (!extent) return "";
  return listNoteText({
    cached: extent.cached,
    confirmedAt: data.confirmedAt,
    phase,
  });
}

/**
 * A scene-feed view, or nothing for a view this page does not know.
 *
 * The guard lives here and the list is its own component, so every hook in
 * `SceneFeedList` runs under a config that exists. That is also what lets the
 * filter hook sit with the numbers its sidebar footer needs: they are
 * computed in the same component.
 */
export function SceneFeedView(props: { view: string }): unknown {
  const config = SCENE_FEEDS[props.view];
  if (!config) return null;
  return <SceneFeedList view={props.view} config={config} />;
}

function SceneFeedList(props: {
  view: string;
  config: SceneFeedConfig;
}): unknown {
  const config = props.config;
  const data = config
    ? (state.d[config.key] as SceneFeedData | undefined)
    : undefined;
  const [zoom, setZoom] = React.useState(1);
  // The released switch: the page's own choice, then this tab's, then the
  // setting (config/released-preference). It mirrors what the dataset read
  // used, because the toolbar writes the page layer and the read follows it.
  const [settings, setSettings] = React.useState<Record<
    string,
    unknown
  > | null>(null);
  React.useEffect(() => {
    let live = true;
    readPluginSettings()
      .then((value) => {
        if (live) setSettings(value);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const includeUpcoming = effectiveIncludeUpcoming(
    state.includeUpcoming,
    settings
  );
  const sceneState = effectiveSceneState(state.sceneState, settings);
  // The cache scope is a criterion too; the setting only seeds it.
  const cacheOnly = effectiveCacheOnly(state.cacheOnly, settings);

  // The window and the scene state are criteria on these lists; the session
  // pick and the setting only seed a list that has none yet. A model over
  // the address is enough to read them before the full one is built.
  const addressModel = filterFromPage(
    { criteria: pageState.criteria },
    FilmListFilterOptions
  );
  const releasedValues = releasedValuesOf(addressModel);
  // Only an explicit released-only set hides the pre-orders; once the list
  // carries criteria, an absent window is both ends, the way the server
  // reads it. A list that has not been seeded yet answers from the session
  // pick and the setting.
  const seeded =
    pageState.criteria.length > 0 ||
    criteriaFromSearch(window.location.search).length > 0;
  const releasedOnly =
    releasedValues.length > 0 && !releasedValues.includes("upcoming");
  const listIncludeUpcoming = releasedValues.length
    ? releasedValues.includes("upcoming")
    : seeded
      ? true
      : includeUpcoming;
  const stateValues = sceneStateValuesOf(addressModel);
  // A list that names criteria but no state is unfiltered by state (the
  // server shows every state then): the toolbar must not claim the saved
  // setting, or a list the reader cleared would still look filtered.
  const quickSceneState =
    stateValues.length > 0 || !seeded
      ? ((stateValues[0] as SceneStateFilter | undefined) ?? sceneState)
      : undefined;
  const listCacheOnly = cachedOnlyOf(addressModel);

  // The scene dialog's page edges: the shared list shell registers them, and
  // finds the cards through this ref (see `ui/scene-list`).
  const gridRef = React.useRef<HTMLDivElement | null>(null);

  // The search mode reads only when something asks it to: a submitted term,
  // a term an address names (a link, a reload, Back/Forward), or the same
  // term asked of another source. `searchRun` is that ask, and every ask is a
  // fresh read — a cached answer belongs to the previous term or source.
  React.useEffect(() => {
    if (props.view !== "search") return;
    if (!state.search) return;
    void pageActions().loadDataset?.("search", true);
  }, [props.view, state.searchRun]);

  // The mode row stays on screen while a mode loads: it is the switch, not
  // the list, and replacing it with the spinner looks like the page broke.
  const modeTabs = (
    <Tabs
      className="sdl-dp-modes"
      active={props.view}
      onSelect={(id) => pageActions().switchView(id)}
      hrefFor={(id: string) => pageActions().viewHref?.(id) ?? ""}
      entries={SCENE_MODES.map((mode) => ({
        id: mode.id,
        label: t(mode.label),
      }))}
    />
  );

  // A read in flight keeps the toolbar in place; only the list area turns into
  // the loading panel. The filter controls are the thing the reader just
  // touched (a search term, a toggle), so they must not disappear under the
  // cursor while the read lands. A failed first read is the shell's error
  // panel, with its Retry.
  const error = data
    ? null
    : (state.err as Record<string, unknown>)[config.key];

  // Newest and Trending are read one window at a time: the dataset already
  // holds the page's rows, and the pager's extent comes from the server. The
  // subscriptions feed is one read of the whole window, so it still slices
  // locally.
  const paged = config.key !== "subscribed";
  const choice = { key: state.sortKey, dir: state.sortDir };
  const perPage = paged
    ? Math.min(pageSize(), MAX_STREAM_PAGE_SIZE)
    : pageSize();
  // A stored-rows order makes a source list local: the newest feed only comes
  // as date-descending, and the ranking only as itself. The subscription feed
  // and the cached list are local anyway.
  const sortForcesCache = sortNeedsCache(props.view, choice);
  const searchForcesCache = searchNeedsCache(props.view, state.search);
  // The stored pages have taken everything this view will ever hold: either
  // the source list is stored whole or the two-page cap is reached. The
  // switch then has no rows left to fetch, so it reads as a fact. The read
  // still follows the effective cache-only value: with it off, a refresh can
  // make the list incomplete again and unlock the switch.
  const fullyStored =
    !!data &&
    (config.key === "newest" || config.key === "trending") &&
    (data.complete === true || (data.stored ?? 0) >= STREAM_MAX_STORED);
  // These lists read the store itself; there is no source answer to switch to,
  // so their button states that instead of pretending it has a second state.
  // A criterion this page cannot ask of a source is a lock too: the list is
  // a stored-rows read whether or not the switch was flipped.
  const criteriaForceCache = filterNeedsCache({
    criteria: pageState.criteria,
  });
  const cacheLocked =
    config.key === "subscribed" ||
    config.key === "cached" ||
    searchForcesCache ||
    sortForcesCache ||
    fullyStored ||
    (quickSceneState !== undefined && cacheOnlyForced(quickSceneState)) ||
    criteriaForceCache;
  const cacheLockedHint = searchForcesCache
    ? t("dp.cache.searched")
    : sortForcesCache
      ? t("dp.cache.sorted")
      : criteriaForceCache
        ? t("dp.cache.locked")
        : fullyStored && data
          ? data.complete === true
            ? t("dp.cache.stored")
            : t("dp.cache.capped", { n: STREAM_MAX_STORED })
          : undefined;
  // The read already carries the page's search (config/search). A paged list
  // arrives in the server's order; the subscriptions feed is one local window
  // and sorts here.
  const rows = (data ? config.items(data) : []) as never;
  const all = paged
    ? rows
    : sortItems(rows, choice, (item) =>
        markedAt(
          String((item as { endpoint?: string }).endpoint ?? ""),
          String((item as { scene?: { id?: string | number } }).scene?.id ?? "")
        )
      );
  const extent =
    data && paged
      ? streamExtent(
          data as TrendingResult,
          config.key === "trending" ? "trending" : "newest",
          perPage,
          // Where the store turned out to hold nothing (see `page-data`): no
          // pager should offer a page past it again.
          state.ceilings[config.key]
        )
      : null;
  const totalItems = extent ? extent.total : all.length;
  const jumpPages = extent ? extent.jumpPages : undefined;
  // A read in flight: a page turn, the first load of a view, a refresh. The
  // grid gives way to Stash's loading panel, as it does on the entity tab.
  const busy = data ? state.loading[config.key] === true : true;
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
  // The saved preferences are the opening filter: seed a list whose address
  // names no criteria, once per mode. An address that names criteria (a back
  // step, an edited link) keeps its own, including the page it opens on; a
  // mode switch drops the filters and is seeded again.
  const seededView = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (seededView.current === props.view) return;
    if (!settings) return;
    seededView.current = props.view;
    if (criteriaFromSearch(window.location.search).length) return;
    let next = filterModel;
    // The saved preference seeds the criterion; the toolbar reads the result.
    if (!includeUpcoming) next = setReleasedValues(next, ["released"]);
    next = setSceneStateValues(next, [sceneState]);
    next = setCachedOnly(next, cacheOnly);
    if (next !== filterModel) pageActions().setFilter?.(next);
  }, [settings, props.view]);
  // The source the list is actually reading: the page layer names one only
  // when the reader picked it, so the dataset's own answer is the fallback
  // (the settings' first enabled box, or this tab's session pick).
  // A re-read blanks `data` while it runs, and the endpoint would fall back
  // to the page layer (empty for a feed) — the pickers then queried every
  // source for a frame and swapped lists. The last resolved source is kept.
  const resolvedEndpoint =
    (data as { source?: { endpoint?: string } } | undefined)?.source
      ?.endpoint ??
    pageState.sourceEndpoint ??
    "";
  const endpointRef = React.useRef("");
  if (resolvedEndpoint) endpointRef.current = resolvedEndpoint;
  const effectiveEndpoint = resolvedEndpoint || endpointRef.current;
  const filterKit = useSceneFilter({
    endpoint: effectiveEndpoint,
    filter: filterModel,
    total: totalItems,
    apply: (next) => pageActions().setFilter?.(next),
    // A feed's pickers offer the entities of the rows in that feed: the
    // ranking's rows for the hot list, the newest window's stored pages for
    // the others. Without it the sections listed the whole catalog.
    // Each feed describes its own row set. Newest is the stored window,
    // trending is the ranking, cached is the whole store; the subscription
    // feed is neither — its rows are the followed entities' scenes, and only
    // the backend can resolve who is followed.
    scope: feedScope(props.view, data as { since?: string } | undefined),
    withSceneSets: true,
    // A list that must read the cache says so instead of offering a choice
    // that cannot be taken.
    hideCache: cacheLocked,
  });
  const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
  // A windowed list draws the rows it was given, so its page number is a fact,
  // not something to clamp; only a locally sliced list can point past its end.
  // The render draws page one while an effect moves the stored page (and the
  // address): mutating the module store during render left a discarded render
  // with a changed store and no matching grid.
  const currentPage = !paged && state.page > totalPages ? 1 : state.page;
  React.useEffect(() => {
    if (!paged && state.page > totalPages) pageActions().setPage?.(1);
  }, [paged, state.page, totalPages]);
  const start = (currentPage - 1) * perPage;
  const slice = paged ? all : all.slice(start, start + perPage);

  /**
   * Read the page the list is on again.
   *
   * A page turn, a page-size change and a search all move the window, and the
   * window is what the read is keyed by — a plain repaint would draw the old
   * page's rows under the new page number.
   */
  const rereadWindow = (): Promise<void> => {
    return paged
      ? (pageActions().loadDataset?.(config.key, true) ?? Promise.resolve())
      : Promise.resolve();
  };

  // The dialog's edge is a page the list has not read yet: the turn waits for
  // its rows before the shell looks for the first card on it.
  const turn = {
    canTurn: (next: number) => next >= 1 && next <= totalPages,
    turnTo: async (next: number) => {
      pageActions().setPage?.(next);
      state.page = next;
      await rereadWindow();
      // Commit the new window before the shell looks for its first card.
      flushSyncWork(() => pageActions().render());
    },
  };

  // The cached list is the store itself, not a source head with a refresh
  // interval; the pager's own count says everything it has to. The other
  // lists say what they are doing: a re-read keeps its rows and says
  // "refreshing", a failed one says why and offers the retry.
  const refreshing = data ? state.refreshing[config.key] === true : false;
  const failed = data ? !refreshing && !!state.err[config.key] : false;
  const streamNote =
    data && config.key !== "cached" ? (
      <>
        {streamNoteText(
          data,
          extent,
          refreshing ? "refreshing" : failed ? "failed" : undefined
        )}
        {failed ? (
          <Button
            size="sm"
            variant="secondary"
            className="sdl-note-retry"
            title={t("dp.state.retry")}
            aria-label={t("dp.state.retry")}
            onClick={() => pageActions().refreshDataset?.(config.key)}
          >
            <Icon icon={faRotate} />
          </Button>
        ) : null}
      </>
    ) : null;

  const changePage = (next: number): void => {
    // The number is named in the address (`?p=`), so a reload or a link opens
    // this page; the view paints it at once (the pager moves under the click)
    // and the rows follow when the read lands.
    pageActions().setPage?.(next);
    state.page = next;
    pageActions().render();
    void rereadWindow();
  };

  // The quick buttons write criteria, the same values the dialog and the
  // sidebar edit; the filter's applier rewrites the address and re-reads.
  const applyFilter = (next: typeof filterModel): void => {
    pageActions().setFilter?.(next);
  };

  // The search mode draws its own body: the mode row, a submit-only search
  // box, and the one window the term answered. The filter hook above runs for
  // it too — hooks cannot be skipped — and draws nothing here; the search
  // window is not a list this page filters.
  // The search mode draws its own body: the mode row, a submit-only search
  // box, and the one window the term answered. It shares this view's mode
  // switching, cards, dialog edges and address, not the list readings above.
  if (props.view === "search") {
    return (
      <SearchPane
        modeTabs={modeTabs}
        includeUpcoming={listIncludeUpcoming}
        sceneState={quickSceneState ?? sceneState}
      />
    );
  }

  return (
    <>
      {modeTabs}
      <SceneListView
        tags={filterKit.tags}
        sidebar={filterKit.sidebar}
        sidebarOpen={filterKit.sidebarOpen}
        onToggleSidebar={() => filterKit.setSidebarOpen(!filterKit.sidebarOpen)}
        toolbar={
          <FilteredToolbar
            filterButton={filterKit.button}
            search={state.search}
            onSearch={(value) => pageActions().setSearch?.(value)}
            sortBy={choice.key}
            sortOptions={sortOptions(props.view)}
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
            cacheOnly={cacheLocked ? true : listCacheOnly}
            cacheOnlyLocked={cacheLocked}
            cacheOnlyLockedHint={cacheLockedHint}
            onCacheOnly={(on) => applyFilter(setCachedOnly(filterModel, on))}
            perPage={perPage}
            onPerPage={(size) => {
              dpSetPrefs({ perPage: size });
              state.page = 1;
              pageActions().render();
              void rereadWindow();
            }}
            zoom={zoom}
            onZoom={setZoom}
            // The ranking answers to the released window too: the server drops
            // the pre-orders it can carry, so the toggle means the same here.
            showReleased
            releasedOnly={releasedOnly}
            onReleasedOnly={(only) =>
              applyFilter(
                setReleasedValues(filterModel, only ? ["released"] : [])
              )
            }
            sceneState={quickSceneState}
            onSceneState={(next) =>
              applyFilter(setSceneStateValues(filterModel, [next]))
            }
            status={streamNote}
            sourceSwitch={<SceneSourceSwitch />}
          />
        }
        page={currentPage}
        perPage={perPage}
        total={totalItems}
        rowsOnPage={slice.length}
        // A feed's index is its reach — the source's count capped at what
        // this stream will store — until the read proves the list whole.
        totalIsApproximate={
          totalItems > 0 &&
          !!extent &&
          data?.complete !== true &&
          data?.exhaustive !== true
        }
        approximateMarker="+"
        approximateTitle={t("dp.pager.approximate")}
        // Jumps stop where the confirmed rows end; "next" walks on and the
        // list grows a page at a time.
        jumpPages={jumpPages}
        loading={busy}
        error={error ? errText(error) : null}
        onRetry={() => {
          (state.err as Record<string, unknown>)[config.key] = null;
          pageActions().ensureData([config.key]);
        }}
        empty={state.search ? t("dp.sceneFeed.noMatch") : t("dp.state.empty")}
        onPage={changePage}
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
              key={`${String(
                (item as { endpoint?: string }).endpoint
              )}:${String(
                (item as { scene?: { id?: string | number } }).scene?.id ??
                  index
              )}`}
              item={item as unknown as SceneItem}
            />
          ))}
        </SceneGrid>
        {filterKit.dialog}
      </SceneListView>
    </>
  );
}

/** What a feed's picker may scope by (see the scope discussion above). */
export function feedScope(
  view: string,
  data: { since?: string } | undefined
): Record<string, unknown> {
  // Every Discover feed lists "missing only" rows, so the pickers must offer
  // the entities of those rows: without it a list with nothing left to show
  // still offered every entity of the ones the library already owns.
  const scope: Record<string, unknown> = { missing_only: true };
  // The ids are this page's own: "subscribed" is the subscription feed (its
  // label is "Subscribed"), "newest" is the source's newest window.
  if (view === "cached") return scope;
  if (view === "trending") return { ...scope, stream: "trend" };
  if (view === "subscribed") {
    if (data?.since) scope.since = data.since;
    return { ...scope, subscribed_only: true };
  }
  return { ...scope, stream: "subscribed" };
}
