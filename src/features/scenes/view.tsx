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
import { listNoteText } from "@/ui/scene-list/list-note";
import type { CatalogWindow } from "@/api/catalog";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { Button, faRotate, Icon } from "@/native/stash";
import { pageActions } from "@/features/core/context";
import { useSceneQuickFilters } from "@/features/core/list-binding";
import {
  DiscoverSceneCard,
  sceneCardKey,
  type SceneItem,
} from "@/features/scene-card";
import { enabledSceneModes, MODE_VIEWS } from "./modes";
import {
  MAX_STREAM_PAGE_SIZE,
  pageSize,
  pageState,
} from "@/features/core/state";
import { errText } from "@/lib/failure-text";
import { useSceneFilter } from "@/features/filter";
import {
  filterItemsBySceneState,
  sceneStateKeyOf,
} from "@/features/filter/decision-visibility";
import {
  readSceneCriteria,
  seedSceneCriteria,
} from "@/features/filter/scene-criteria";
import { useDecisionRepaint } from "@/stores/decision-repaint";
import { useSceneList } from "@/ui/scene-list/use-scene-list";
import { SceneGrid, SceneListView } from "@/ui/scene-list/view";
import { streamExtent } from "./data";
import { SceneToolbar } from "./toolbar";
import { RefreshMenu } from "./refresh-menu";
import { StreamRefresh } from "./stream-refresh";
import { refreshSyncClock, useSyncClock } from "./sync-clock";
import { sortNeedsCache } from "@/config/sort";
import { searchNeedsCache } from "@/config/search";
import { filterNeedsCache } from "@/features/filter/host";
import { Tabs } from "@/ui/controls/tabs";
import { useMountedRef } from "@/ui/hooks/use-mounted-ref";
import { SearchPane } from "./search";

interface SceneFeedData {
  items?: unknown[];
  /** The stream head's confirmation, from the server (not the read time). */
  confirmedAt?: number;
  /** The read's pager window; `whole` drops the approximate mark. */
  window?: CatalogWindow;
}

/**
 * What the list can answer, and when its head was last read.
 *
 * The rows the stored source pages hold, and the age of the stream's refresh
 * interval. The subscription feed has no stream of its own: its head is the
 * `Sync` pass's, so the caller passes that clock instead. Drawn at the right
 * of the toolbar row.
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
 * `SceneFeedList` runs under a real feed view. That is also what lets the
 * filter hook sit with the numbers its sidebar footer needs: they are
 * computed in the same component.
 */
export function SceneFeedView(props: { view: string }): unknown {
  if (!MODE_VIEWS.includes(props.view as (typeof MODE_VIEWS)[number])) {
    return null;
  }
  return <SceneFeedList view={props.view} />;
}

function SceneFeedList(props: { view: string }): unknown {
  const data = pageState.d[props.view] as SceneFeedData | undefined;
  // The released switch: the page's own choice, then this tab's, then the
  // setting (config/list-preferences). It mirrors what the dataset read
  // used, because the toolbar writes the page layer and the read follows it.
  const [settings, setSettings] = React.useState<Record<
    string,
    unknown
  > | null>(null);
  const mounted = useMountedRef();
  React.useEffect(() => {
    readPluginSettings()
      .then((value) => {
        if (mounted.current) setSettings(value);
      })
      .catch(() => undefined);
  }, []);
  // The scene dialog's page edges: the shared list shell registers them, and
  // finds the cards through this ref (see `ui/scene-list`).

  // The search mode reads only when something asks it to: a submitted term,
  // a term an address names (a link, a reload, Back/Forward), or the same
  // term asked of another source. `searchRun` is that ask, and every ask is a
  // fresh read — a cached answer belongs to the previous term or source.
  React.useEffect(() => {
    if (props.view !== "search") return;
    if (!pageState.search) return;
    void pageActions().loadDataset?.("search", true);
  }, [props.view, pageState.searchRun]);

  // The mode row stays on screen while a mode loads: it is the switch, not
  // the list, and replacing it with the spinner looks like the page broke.
  const modeTabs = (
    <Tabs
      className="sdl-dp-modes"
      active={props.view}
      onSelect={(id) => pageActions().switchView(id)}
      hrefFor={(id: string) => pageActions().viewHref?.(id) ?? ""}
      entries={enabledSceneModes().map((mode) => ({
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
  const error = data ? null : pageState.err[props.view];

  // Every feed is read one page at a time: the dataset holds the page's rows,
  // the pager's extent comes from the server's count, and the sort is the
  // store's. The subscription feed used to be one 200-row read sliced here,
  // which both capped that list and made its number the loaded length.
  const perPage = Math.min(pageSize(), MAX_STREAM_PAGE_SIZE);
  // The read already carries the page's search (config/search) and the
  // store's order: the rows are drawn as they came, never sorted or sliced
  // again here.
  const rawRows = (data?.items ?? []) as SceneItem[];
  const extent = data ? streamExtent(data, perPage) : null;
  const totalItems = extent ? extent.total : rawRows.length;
  const jumpPages = extent ? extent.jumpPages : undefined;
  // A read in flight: a page turn, the first load of a view, a refresh. The
  // grid gives way to Stash's loading panel, as it does on the entity tab.
  const busy = data ? pageState.loading[props.view] === true : true;
  // The criteria and their quick values, the way every page-layer list reads
  // them (features/core/list-binding).
  const quick = useSceneQuickFilters(settings);
  const revision = useDecisionRepaint((state) => state.revision);
  const stateKey = sceneStateKeyOf(quick.model);
  // Project the decisions store onto the rows already on screen, so the
  // closed dialog's mark lands at once while the authoritative read runs.
  const rows = React.useMemo(() => {
    const states = stateKey ? new Set(stateKey.split(",")) : null;
    return filterItemsBySceneState(rawRows, states);
  }, [rawRows, stateKey, revision]);
  // The saved preferences are the opening filter: seed a list whose address
  // names no criteria, once per mode. An address that names criteria (a back
  // step, an edited link) keeps its own, including the page it opens on; a
  // mode switch drops the filters and is seeded again.
  const seededView = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (seededView.current === props.view) return;
    if (!settings) return;
    seededView.current = props.view;
    if (quick.seeded) return;
    // The saved answers seed the criteria; the toolbar reads the result.
    const next = seedSceneCriteria(quick.model, quick.defaults);
    if (next !== quick.model) pageActions().setFilter?.(next);
  }, [settings, props.view]);
  // The source the list is actually reading: the page layer names one only
  // when the reader picked it, so the dataset's own answer is the fallback
  // (the settings' first enabled box, or the browser's pick).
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
    filter: quick.model,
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
  });
  const totalPages = Math.max(1, Math.ceil(totalItems / perPage));

  /**
   * Read the page the list is on again.
   *
   * A page turn, a page-size change and a search all move the window, and the
   * window is what the read is keyed by — a plain repaint would draw the old
   * page's rows under the new page number.
   */
  // The dialog's edge is a page the list has not read yet: the turn waits for
  // its rows before the shell looks for the first card on it (the shared
  // list window does the waiting).
  const list = useSceneList({
    page: pageState.page,
    pages: totalPages,
    perPage,
    total: totalItems,
    rowsOnPage: rows.length,
    jumpPages,
    loading: busy,
    error: error ? errText(error) : null,
    turnTo: (next) =>
      // The number is named in the address (`?p=`), so a reload or a link
      // opens this page; the rows follow when the read lands.
      pageActions().turnDataset?.(props.view, next) ?? Promise.resolve(),
    repaint: () => pageActions().render(),
  });

  // The cached list is the store itself, not a source head with a refresh
  // interval; the pager's own count says everything it has to. The other
  // lists say what they are doing: a re-read keeps its rows and says
  // "refreshing", a failed one says why and offers the retry.
  const refreshing = data ? pageState.refreshing[props.view] === true : false;
  const failed = data ? !refreshing && !!pageState.err[props.view] : false;
  // The subscription feed's rows come from `Sync`, not from a stream: its
  // head was read at the last pass. One shared store answers the time (the
  // page load's own `Sync` updates it too), so a repaint costs no process.
  const lastSyncAt = useSyncClock((state) => state.at);
  React.useEffect(() => {
    if (props.view === "subscribed") refreshSyncClock();
  }, [props.view]);
  // A list answering from stored rows only has nothing to refresh from the
  // source: the same rules `resolveBase` uses to turn a read cache-only.
  const criteria = readSceneCriteria(quick.model, quick.defaults, quick.seeded);
  const cacheOnly =
    criteria.cacheOnly ||
    sortNeedsCache(pageState.view, {
      key: pageState.sortKey,
      dir: pageState.sortDir,
    }) ||
    searchNeedsCache(pageState.view, pageState.search) ||
    filterNeedsCache({ criteria: quick.model.criteriaQueryParams() });
  const noteSource =
    props.view === "subscribed" ? { confirmedAt: lastSyncAt } : (data ?? {});
  const streamNote =
    data && props.view !== "cached" ? (
      <>
        {streamNoteText(
          noteSource,
          extent,
          refreshing ? "refreshing" : failed ? "failed" : undefined
        )}
        {failed ? (
          <Button
            size="sm"
            variant="secondary"
            className="sdl-note-retry"
            title={t("sdl.state.retry")}
            aria-label={t("sdl.state.retry")}
            onClick={() => pageActions().refreshDataset?.(props.view)}
          >
            <Icon icon={faRotate} />
          </Button>
        ) : null}
      </>
    ) : null;

  // The search mode draws its own body: the mode row, a submit-only search
  // box, and the one window the term answered. It shares this view's mode
  // switching, cards, dialog edges and address, not the list readings above;
  // the hooks above still run because hooks cannot be skipped.
  if (props.view === "search") {
    return <SearchPane modeTabs={modeTabs} />;
  }

  return (
    <>
      {modeTabs}
      <SceneListView
        {...list.viewProps}
        items={rows}
        tags={filterKit.tags}
        sidebar={filterKit.sidebar}
        sidebarOpen={filterKit.sidebarOpen}
        onToggleSidebar={() => filterKit.setSidebarOpen(!filterKit.sidebarOpen)}
        toolbar={
          <SceneToolbar
            view={props.view}
            filterButton={filterKit.button}
            perPage={perPage}
            zoom={list.zoom}
            onZoom={list.setZoom}
            status={streamNote}
            quick={quick}
            // The subscription feed is the one list a manual `Sync` refreshes
            // (without a source there is nothing to name); the two source
            // lists re-read themselves with their clocks reset.
            extra={
              props.view === "subscribed" && effectiveEndpoint ? (
                <RefreshMenu
                  endpoint={effectiveEndpoint}
                  onSynced={refreshSyncClock}
                />
              ) : props.view === "newest" || props.view === "trending" ? (
                <StreamRefresh view={props.view} cacheOnly={cacheOnly} />
              ) : undefined
            }
          />
        }
        // A feed's index is its reach — the source's count capped at what
        // this stream will store — until the read proves the list whole.
        totalIsApproximate={
          totalItems > 0 && !!extent && data?.window?.whole !== true
        }
        approximateMarker="+"
        approximateTitle={t("sdl.scenes.list.pager.approximate")}
        onRetry={() => {
          pageState.err[props.view] = null;
          pageActions().ensureData([props.view]);
        }}
      >
        <SceneGrid zoom={list.zoom}>
          {rows.map((item, index) => (
            <DiscoverSceneCard key={sceneCardKey(item, index)} item={item} />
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
