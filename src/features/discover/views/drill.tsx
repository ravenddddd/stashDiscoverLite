/**
 * The drill pages: Subscribed (the subscriptions' window), Newest (the
 * source's own newest list) and Trending.
 *
 * They share their shape: the injected tab's toolbar, index line, grid and
 * sticky footer pager (see `src/ui/scene-list`). What differs is where the
 * items come from and how they sort; Trending hides the date sort (its own
 * ranking is the order) but keeps the released switch, which the server
 * applies to the ranking by dropping the pre-orders it can carry.
 *
 * Studio releases used to be a third drill page. It duplicated the Discover tab
 * on a local studio page — same question ("which of this studio's scenes am I
 * missing?"), different window — so it now lives only on the studio page.
 */
import { readPluginSettings } from "@/config/plugin-settings";
import { cacheOnlyForced, effectiveCacheOnly } from "@/config/cache-preference";
import { effectiveIncludeUpcoming } from "@/config/released-preference";
import { effectiveSceneState } from "@/config/scene-state";
import { listNoteText } from "@/ui/list-note";
import { t } from "@/lib/i18n";
import { flushSyncWork, React } from "@/ui/react";
import { pageActions } from "../context";
import { DiscoverSceneCard, type SceneItem } from "../render/scene-cards";
import {
  dpSetPrefs,
  MAX_STREAM_PAGE_SIZE,
  pageSize,
  pageState as state,
} from "../state";
import { filterItems, sortItems } from "../ui/dom";
import { errText, loadingText, StateBox } from "../ui/status";
import { FilteredToolbar } from "@/ui/filtered-toolbar";
import { SceneGrid, SceneListView } from "@/ui/scene-list";
import { registerListPager } from "@/ui/list-pager";
import { streamExtent, type TrendingResult } from "../data/datasets";
import { DrillSourceSwitch } from "../ui/drill-source-switch";
import { Tabs } from "../ui/tabs";

interface DrillData {
  latest?: unknown[];
  items?: unknown[];
  fetchedAt?: number;
  /** The stream head's confirmation, from the server (not the read time). */
  confirmedAt?: number;
  complete?: boolean;
}

interface DrillConfig {
  title: string;
  key: string;
  items(data: DrillData): unknown[];
  sort: string;
  days?: boolean;
  inlib?: boolean;
  /** The server pages the list; the toolbar must not sort a single page. */
  sortable?: boolean;
}

/** The films tab's modes, in tab order. */
const MODES = [
  { id: "latest", label: "dp.nav.subscribed" },
  { id: "newest", label: "dp.nav.latest" },
  { id: "trending", label: "dp.nav.trending" },
  { id: "cached", label: "dp.nav.cached", title: "dp.nav.cachedHint" },
] as const;

/** The drill configurations; the chrome uses the titles. */
export const DRILL: Record<string, DrillConfig> = {
  latest: {
    title: "Subscribed",
    key: "latest",
    items: (data) => data.latest || [],
    sort: "date-desc",
  },
  newest: {
    title: "Newest",
    key: "newest",
    items: (data) => data.items || [],
    sort: "date-desc",
  },
  trending: {
    title: "Trending",
    key: "trending",
    items: (data) => data.items || [],
    sort: "hot",
    inlib: true,
  },
  cached: {
    title: "Cached",
    key: "cached",
    items: (data) => data.items || [],
    sort: "date-desc",
    // The server pages this list by release date; sorting one page in the
    // browser would disagree with the pager.
    sortable: false,
  },
};

/**
 * What the list can answer, and when its head was last read.
 *
 * The rows the stored source pages hold, and the age of the 12-hour clock —
 * not the background sync's, which the settings page reports and which says
 * nothing about the list on screen. Drawn at the right of the toolbar row.
 */
export function streamNoteText(
  data: { confirmedAt?: number },
  extent: { cached: number } | null
): string {
  if (!extent) return "";
  return listNoteText({
    cached: extent.cached,
    confirmedAt: data.confirmedAt,
  });
}

export function DrillView(props: { view: string }): unknown {
  const config = DRILL[props.view];
  const data = config
    ? (state.d[config.key] as DrillData | undefined)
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
  const cacheOnly = effectiveCacheOnly(state.cacheOnly, settings);

  // The scene dialog's page edges: the shared list shell registers them, and
  // finds the cards through this ref (see `ui/scene-list`).
  const gridRef = React.useRef<HTMLDivElement | null>(null);

  if (!config) return null;

  // The mode row stays on screen while a mode loads: it is the switch, not
  // the list, and replacing it with the spinner looks like the page broke.
  const modeTabs = (
    <Tabs
      className="sdr-dp-modes"
      active={props.view}
      onSelect={(id) => pageActions().switchView(id)}
      entries={MODES.map((mode) => ({
        id: mode.id,
        label: t(mode.label),
        title: "title" in mode ? t(mode.title) : undefined,
      }))}
    />
  );

  if (!data) {
    const error = (state.err as Record<string, unknown>)[config.key];
    return (
      <>
        {modeTabs}
        {error ? (
          <StateBox
            kind="error"
            message={errText(error)}
            retry={() => {
              (state.err as Record<string, unknown>)[config.key] = null;
              pageActions().ensureData([config.key]);
            }}
          />
        ) : (
          <StateBox kind="loading" message={loadingText()} />
        )}
      </>
    );
  }

  // Newest and Trending are read one window at a time: the dataset already
  // holds the page's rows, and the pager's extent comes from the server. The
  // subscriptions feed is one read of the whole window, so it still slices
  // locally.
  const paged = config.key !== "latest";
  const cached = config.key === "cached";
  const sort = cached
    ? state.cachedSort
    : config.sortable === false
      ? config.sort
      : state.sort || config.sort;
  const perPage = paged
    ? Math.min(pageSize(), MAX_STREAM_PAGE_SIZE)
    : pageSize();
  // The subscription feed, the cached list and the decision views (wanted or
  // ignored) read the store itself; there is no source answer to switch to, so
  // their button states the fact instead of pretending it has a second state.
  const cacheLocked =
    config.key === "latest" ||
    config.key === "cached" ||
    cacheOnlyForced(sceneState);
  // The cached list arrives in the order the server read it; sorting the
  // window in the browser would disagree with the pager.
  const filtered = filterItems(config.items(data) as never, state.search);
  const all = cached ? filtered : sortItems(filtered, sort);
  const extent = paged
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
  const busy = state.loading[config.key] === true;
  const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
  // A windowed list draws the rows it was given, so its page number is a fact,
  // not something to clamp; only a locally sliced list can point past its end.
  if (!paged && state.page > totalPages) state.page = 1;
  const start = (state.page - 1) * perPage;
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

  // The cached list is the store itself, not a source head with a 12-hour
  // confirmation; the pager's own count says everything it has to.
  const streamNote =
    config.key === "cached" ? "" : streamNoteText(data, extent);

  /** Re-read the cached window in another order, from page one. */
  const changeCachedSort = (next: string): void => {
    state.cachedSort = next;
    state.page = 1;
    pageActions().setPage?.(1);
    pageActions().render();
    void rereadWindow();
  };
  const cachedKey = state.cachedSort.startsWith("marked") ? "marked" : "date";
  const cachedDesc = !state.cachedSort.endsWith("asc");
  const changeCachedKey = (key: string): void => {
    changeCachedSort(`${key}-${cachedDesc ? "desc" : "asc"}`);
  };
  const changePage = (next: number): void => {
    // The number is named in the address (`?p=`), so a reload or a link opens
    // this page; the view paints it at once (the pager moves under the click)
    // and the rows follow when the read lands.
    pageActions().setPage?.(next);
    state.page = next;
    pageActions().render();
    void rereadWindow();
  };

  // The button is the page layer: it rides in the address and is forgotten
  // with the page. The shell drops the datasets and reads them again.
  const toggleReleased = (releasedOnly: boolean): void => {
    pageActions().setIncludeUpcoming?.(!releasedOnly);
  };

  return (
    <>
      {modeTabs}
      <SceneListView
        toolbar={
          <FilteredToolbar
            search={state.search}
            onSearch={(value) => {
              state.search = value;
              state.page = 1;
              pageActions().render();
              void rereadWindow();
            }}
            sortDirection={
              cached
                ? cachedDesc
                  ? "desc"
                  : "asc"
                : sort === "date-asc"
                  ? "asc"
                  : "desc"
            }
            onSortDirection={(direction) => {
              if (cached) {
                changeCachedSort(`${cachedKey}-${direction}`);
                return;
              }
              state.sort = direction === "asc" ? "date-asc" : "date-desc";
              pageActions().render();
            }}
            showSort={config.sort !== "hot"}
            cacheOnly={cacheLocked ? true : cacheOnly}
            cacheOnlyLocked={cacheLocked}
            onCacheOnly={(on) => pageActions().setCacheOnly?.(on)}
            sortBy={cached ? cachedKey : undefined}
            sortOptions={
              cached
                ? [
                    { value: "date", label: t("dp.sort.byDate") },
                    { value: "marked", label: t("dp.sort.byMarked") },
                  ]
                : undefined
            }
            onSortBy={cached ? changeCachedKey : undefined}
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
            releasedOnly={!includeUpcoming}
            onReleasedOnly={toggleReleased}
            sceneState={sceneState}
            onSceneState={(next) => pageActions().setSceneState?.(next)}
            status={streamNote}
            sourceSwitch={<DrillSourceSwitch />}
          />
        }
        page={state.page}
        perPage={perPage}
        total={totalItems}
        // Jumps stop where the confirmed rows end; "next" walks on and the
        // list grows a page at a time.
        jumpPages={jumpPages}
        loading={busy}
        onPage={changePage}
        gridRef={gridRef}
        turn={turn}
        registerPager={registerListPager}
      >
        {/* The shell swaps the grid for Stash's loading panel while a page is
          read; a click on an empty ranking still needs its own sentence. */}
        {!all.length ? (
          <StateBox
            kind="empty"
            message={state.search ? t("dp.drill.noMatch") : t("dp.state.empty")}
          />
        ) : (
          <SceneGrid
            zoom={zoom}
            className="sdr-native-grid"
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
                options={{ days: config.days, inlib: config.inlib }}
              />
            ))}
          </SceneGrid>
        )}
      </SceneListView>
    </>
  );
}
