// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The search mode's body: one submitted term, one source request, one window.
 *
 * The Discover page's lists only ever show what Sync crawled, so a scene whose
 * performer nobody subscribed to is invisible to them. This mode asks the
 * source's own full-text search instead (`searchScenes`): title, code,
 * performers, studio and date all match the same term, and the page draws the
 * window it answered — the source's maximum of 100 rows, in relevance order.
 *
 * Nothing is read when the mode opens. Enter is the read; the filters and the
 * sort narrow and reorder the window already in hand, and paging slices it
 * locally. The reader's own decisions and the released window still mean what
 * they mean on the other lists, so they are applied here too — over the window,
 * not as query conditions the source does not have.
 */
import type { SceneStateFilter } from "@/config/scene-state";
import { defaultDirFor, sortOptions, type SortKey } from "@/config/sort";
import { localDateStr } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { markedAt } from "@/stores/decisions";
import { FilteredToolbar } from "@/ui/scene-list/toolbar";
import { registerListPager } from "@/ui/scene-list/pager";
import { flushSyncWork, React } from "@/ui/react";
import { SceneGrid, SceneListView } from "@/ui/scene-list";
import { pageActions } from "../context";
import type { SourceSearchResult } from "../data/datasets";
import { DiscoverSceneCard, type SceneItem } from "../render/scene-cards";
import { dpSetPrefs, pageSize, pageState as state } from "../state";
import { sortItems } from "../ui/dom";
import { SceneSourceSwitch } from "../ui/scene-source-switch";
import { errText, StateBox } from "../ui/status";

/** A card's release date is on or before today (+ any date at all). */
function releasedOk(item: SceneItem, includeUpcoming: boolean): boolean {
  if (includeUpcoming) return true;
  const date = String(
    (item.scene as { release_date?: string } | undefined)?.release_date ?? ""
  );
  return !!date && date <= localDateStr(new Date());
}

/**
 * The tri-state filter, over the window's cards.
 *
 * The store answers it server-side for the lists; a source
 * search carries no such condition, and the decision is the plugin's own, so
 * it is applied to the rows in hand. `normal` drops both intentions, ignored
 * included — the other lists hide ignored rows by default too.
 */
function stateOk(item: SceneItem, filter: SceneStateFilter): boolean {
  const value = String((item as { state?: string }).state ?? "none");
  if (filter === "wanted") return value === "wanted";
  if (filter === "ignored") return value === "ignored";
  return value !== "wanted" && value !== "ignored";
}

/** "The source has N · this window holds M · the filters leave K". */
function summaryText(total: number, fetched: number, shown: number): string {
  if (!fetched) return "";
  const parts = [t("dp.search.total", { n: total || fetched })];
  if (total > fetched) parts.push(t("dp.search.fetched", { n: fetched }));
  if (shown !== fetched) parts.push(t("dp.search.shown", { n: shown }));
  return parts.join(" · ");
}

export function SearchPane(props: {
  /** The mode row, which stays on screen whatever the list is doing. */
  modeTabs: unknown;
  includeUpcoming: boolean;
  sceneState: SceneStateFilter;
}): unknown {
  const data = state.d.search as SourceSearchResult | undefined;
  const error = (state.err as Record<string, unknown>).search;
  const busy = state.loading.search === true;
  const [zoom, setZoom] = React.useState(1);
  const gridRef = React.useRef<HTMLDivElement | null>(null);

  const perPage = pageSize();
  const choice = { key: state.sortKey, dir: state.sortDir };
  const rows = (data?.items ?? []) as unknown as SceneItem[];
  const filtered = rows.filter(
    (item) =>
      releasedOk(item, props.includeUpcoming) && stateOk(item, props.sceneState)
  );
  const sorted = sortItems(filtered, choice, (item) =>
    markedAt(
      String((item as { endpoint?: string }).endpoint ?? ""),
      String((item as { scene?: { id?: string | number } }).scene?.id ?? "")
    )
  );
  const totalPages = Math.max(1, Math.ceil(sorted.length / perPage));
  // The page is the address's, so it moves through the action, not the module
  // store during render; the render itself draws the page it will settle on.
  const currentPage = state.page > totalPages ? 1 : state.page;
  React.useEffect(() => {
    if (state.page > totalPages) pageActions().setPage?.(1);
  }, [state.page, totalPages]);
  const start = (currentPage - 1) * perPage;
  const slice = sorted.slice(start, start + perPage);
  const summary = data
    ? summaryText(Number(data.total) || rows.length, rows.length, sorted.length)
    : "";

  const changePage = (next: number): void => {
    pageActions().setPage?.(next);
    state.page = next;
    pageActions().render();
  };

  const turn = {
    canTurn: (next: number) => next >= 1 && next <= totalPages,
    turnTo: async (next: number) => {
      pageActions().setPage?.(next);
      state.page = next;
      flushSyncWork(() => pageActions().render());
    },
  };

  const toolbar = (
    <FilteredToolbar
      search={state.search}
      onSearch={() => undefined}
      manual
      onSubmit={(value) => pageActions().submitSearch?.(value)}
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
        dpSetPrefs({ perPage: size });
        state.page = 1;
        pageActions().render();
      }}
      zoom={zoom}
      onZoom={setZoom}
      // The search asks the source, so the released window and the reader's
      // decisions are the only filters that mean anything here; cache-only
      // and the list source switch are not offered.
      showReleased
      releasedOnly={!props.includeUpcoming}
      onReleasedOnly={(on) => pageActions().setIncludeUpcoming?.(!on)}
      sceneState={props.sceneState}
      onSceneState={(next) => pageActions().setSceneState?.(next)}
      status={summary}
      sourceSwitch={<SceneSourceSwitch />}
    />
  );

  let body: unknown;
  if (!state.search) {
    body = <StateBox kind="empty" message={t("dp.search.prompt")} />;
  } else if (!data && error) {
    body = (
      <StateBox
        kind="error"
        message={errText(error)}
        retry={() => {
          delete (state.err as Record<string, unknown>).search;
          void pageActions().loadDataset?.("search", true);
        }}
      />
    );
  } else if (!data) {
    body = <StateBox kind="loading" />;
  } else if (!sorted.length) {
    body = <StateBox kind="empty" message={t("dp.search.noMatch")} />;
  } else {
    body = (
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
            item={item}
          />
        ))}
      </SceneGrid>
    );
  }

  return (
    <>
      {props.modeTabs}
      <SceneListView
        toolbar={toolbar}
        page={currentPage}
        perPage={perPage}
        total={sorted.length}
        rowsOnPage={slice.length}
        loading={busy}
        onPage={changePage}
        gridRef={gridRef}
        turn={turn}
        registerPager={registerListPager}
      >
        {body}
      </SceneListView>
    </>
  );
}
