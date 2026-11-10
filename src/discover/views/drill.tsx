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
import { effectiveIncludeUpcoming } from "@/config/released-preference";
import { effectiveSceneState } from "@/config/scene-state";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { DiscoverSceneCard, type SceneItem } from "../render/scene-cards";
import { nextFrame } from "@/lib/next-frame";
import {
  dpSetPrefs,
  MAX_STREAM_PAGE_SIZE,
  pageSize,
  pageState as state,
} from "../state";
import { filterItems, sortItems } from "../ui/dom";
import { errText, loadingText, StateBox } from "../ui/status";
import { Pagination, PaginationIndex } from "@/native/Pagination";
import { LoadingIndicator } from "@/native/LoadingIndicator";
import { FilteredToolbar } from "@/ui/filtered-toolbar";
import { SceneGrid, SceneList } from "@/ui/scene-list";
import { layoutCardGrid } from "@/ui/card-grid";
import { streamExtent, type TrendingResult } from "../data/datasets";
import { ageText } from "@/lib/age";

interface DrillData {
  latest?: unknown[];
  items?: unknown[];
  fetchedAt?: number;
  /** The stream head's confirmation, from the server (not the read time). */
  confirmedAt?: number;
  complete?: boolean;
  cacheTrim?: { kept: number; seen: number } | null;
}

interface DrillConfig {
  title: string;
  key: string;
  items(data: DrillData): unknown[];
  sort: string;
  days?: boolean;
  inlib?: boolean;
}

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
};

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

  // The scene dialog's page edges (discover/list-pager): registered once, and
  // the ref below is rebuilt each render with the page it can turn to.
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  const turnRef = React.useRef<(delta: 1 | -1) => Promise<Element | null>>(
    async () => null
  );
  const canRef = React.useRef<(delta: 1 | -1) => boolean>(() => false);
  React.useEffect(() => {
    const unregister = pageActions().registerListPager?.({
      owns: () => true,
      canTurn: (delta) => canRef.current(delta),
      turn: (delta) => turnRef.current(delta),
    });
    return () => {
      if (typeof unregister === "function") unregister();
    };
  }, []);

  // The native card width, written by the same pass the injected tab uses.
  // The key includes the page and the filter: a new page brings new cards
  // with no inline width, and without this pass they fall back to their
  // natural size (huge).
  const layoutKey = [
    state.page,
    state.search,
    state.sort,
    zoom,
    config ? config.key : "",
  ].join("|");
  React.useLayoutEffect(() => {
    layoutCardGrid();
  }, [data, layoutKey]);
  React.useEffect(() => {
    const relayout = () => layoutCardGrid();
    window.addEventListener("resize", relayout);
    return () => window.removeEventListener("resize", relayout);
  }, []);

  if (!config) return null;
  if (!data) {
    const error = (state.err as Record<string, unknown>)[config.key];
    return error ? (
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
    );
  }

  // Newest and Trending are read one window at a time: the dataset already
  // holds the page's rows, and the pager's extent comes from the server. The
  // subscriptions feed is one read of the whole window, so it still slices
  // locally.
  const paged = config.key !== "latest";
  const sort = state.sort || config.sort;
  const perPage = paged
    ? Math.min(pageSize(), MAX_STREAM_PAGE_SIZE)
    : pageSize();
  const all = sortItems(
    filterItems(config.items(data) as never, state.search),
    sort
  );
  const extent = paged
    ? streamExtent(
        data as TrendingResult,
        config.key as "newest" | "trending",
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

  canRef.current = (delta) => {
    const next = state.page + delta;
    return next >= 1 && next <= totalPages;
  };

  turnRef.current = async (delta) => {
    const next = state.page + delta;
    if (next < 1 || next > totalPages) return null;
    pageActions().setPage?.(next);
    state.page = next;
    // The dialog's edge is a page the list has not read yet: wait for its
    // rows before looking for the first card on it.
    await rereadWindow();
    pageActions().render();
    await nextFrame();
    const cards =
      gridRef.current?.querySelectorAll<HTMLElement>(".sdr-scene-card");
    if (!cards?.length) return null;
    return delta > 0 ? (cards[0] ?? null) : (cards[cards.length - 1] ?? null);
  };

  // What the list can answer right now: how many rows the stored source pages
  // hold against the reach the pager shows, and when their head was last
  // confirmed against the source (the 12-hour clock, not the background
  // sync's). Two different questions, and the reason a column of numbers is
  // worth one muted line under the index.
  const streamNote = extent
    ? [
        data.complete
          ? t("dp.pager.cachedDone", { cached: extent.cached })
          : t("dp.pager.cached", {
              cached: extent.cached,
              reach: extent.total,
            }),
        data.confirmedAt
          ? t("dp.pager.confirmed", {
              age: ageText(Date.now() - data.confirmedAt),
            })
          : t("dp.pager.unconfirmed"),
      ].join(" · ")
    : "";

  const trimNote = data.cacheTrim ? (
    <button
      type="button"
      className="sdr-dp-cachetrim"
      title={t("dp.pager.cacheTitle", {
        kept: data.cacheTrim.kept,
        seen: data.cacheTrim.seen,
      })}
      aria-label={t("dp.pager.cacheTitle", {
        kept: data.cacheTrim.kept,
        seen: data.cacheTrim.seen,
      })}
      onClick={() => pageActions().refresh()}
    >
      {t("dp.pager.cacheIncomplete")}
    </button>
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

  // The button is the page layer: it rides in the address and is forgotten
  // with the page. The shell drops the datasets and reads them again.
  const toggleReleased = (releasedOnly: boolean): void => {
    pageActions().setIncludeUpcoming?.(!releasedOnly);
  };

  return (
    <SceneList
      toolbar={
        <FilteredToolbar
          search={state.search}
          onSearch={(value) => {
            state.search = value;
            state.page = 1;
            pageActions().render();
            void rereadWindow();
          }}
          sortDirection={sort === "date-asc" ? "asc" : "desc"}
          onSortDirection={(direction) => {
            state.sort = direction === "asc" ? "date-asc" : "date-desc";
            pageActions().render();
          }}
          showSort={config.sort !== "hot"}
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
        />
      }
      index={
        <PaginationIndex
          loading={busy}
          itemsPerPage={perPage}
          currentPage={state.page}
          totalItems={totalItems}
          metadataByline={
            streamNote ? (
              <>
                {streamNote}
                {trimNote ? " · " : ""}
                {trimNote}
              </>
            ) : (
              trimNote
            )
          }
        />
      }
      pager={
        totalItems > perPage ? (
          <div className="sdr-pager">
            <Pagination
              itemsPerPage={perPage}
              currentPage={state.page}
              totalItems={totalItems}
              onChangePage={changePage}
              pagePopupPlacement="top"
              // Jumps stop where the confirmed rows end; "next" walks on and
              // the list grows a page at a time.
              jumpLimit={jumpPages}
            />
          </div>
        ) : null
      }
    >
      {busy ? (
        // The same swap the entity tab makes: Stash's loading panel in place
        // of the grid, and the index hidden with it (`PaginationIndex`). A
        // page read is a query like any other; dimming the old rows made the
        // wait look like a hover state.
        <LoadingIndicator />
      ) : !all.length ? (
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
    </SceneList>
  );
}
