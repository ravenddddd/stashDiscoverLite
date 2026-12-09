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
import {
  defaultIncludeUpcoming,
  defaultSceneState,
} from "@/config/list-preferences";
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { defaultDirFor, sortOptions, type SortKey } from "@/config/sort";
import { localDateStr } from "@/lib/dates";
import { t, tn } from "@/lib/i18n";
import { markedAt } from "@/stores/decisions";
import { FilteredToolbar } from "@/ui/scene-list/toolbar";
import { React } from "@/ui/react";
import { SceneGrid, SceneListView, useSceneList } from "@/ui/scene-list";
import { pageActions } from "@/features/discover/context";
import { criterionValuesOf } from "@/features/filter/criteria";
import { filterFromPage } from "@/features/filter/host";
import type { ListFilterModel } from "@/native/filter/filter";
import {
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
import { sortItems } from "@/lib/sort-items";
import { SceneSourceSwitch } from "@/features/discover/ui/scene-source-switch";
import { errText } from "@/lib/errors";
import { StatePanel } from "@/ui/scene-list/state";

/** The release window's values this filter knows; anything else is both ends. */
function releaseWindowValues(values: readonly string[]): string[] {
  return values.filter((value) => value === "released" || value === "upcoming");
}

/**
 * A card is inside the released window the criterion names.
 *
 * An empty window (or one naming both ends) keeps every row; one end keeps
 * the rows of that side, a row without a date counting as upcoming the way
 * the store reads it.
 */
function releasedOk(
  item: SceneItem,
  values: readonly string[],
  today: string
): boolean {
  const wanted = releaseWindowValues(values);
  if (!wanted.length) return true;
  if (wanted.includes("released") && wanted.includes("upcoming")) return true;
  const date = String(item.scene?.release_date ?? "");
  const upcoming = !date || date > today;
  return upcoming ? wanted.includes("upcoming") : wanted.includes("released");
}

/**
 * The decision filter, over the window's cards.
 *
 * The criterion names a set of states; a row whose state is neither wanted
 * nor ignored is normal. An unnamed (or unrecognised) set is every state,
 * which is what the server answers too.
 */
function stateOk(item: SceneItem, states: readonly string[] | null): boolean {
  if (!states) return true;
  const named = states.filter(
    (value) => value === "normal" || value === "wanted" || value === "ignored"
  );
  if (!named.length) return true;
  const value = String(item.state ?? "none");
  const kind =
    value === "wanted" ? "wanted" : value === "ignored" ? "ignored" : "normal";
  return named.includes(kind);
}

/**
 * The release window the criteria name, or the saved answer a fresh list
 * opens with (the lists seed their own window; before that the setting is
 * what their read uses).
 */
function releaseWindowOf(
  filter: ListFilterModel,
  settings: Record<string, unknown>,
  seeded: boolean
): string[] {
  const values = criterionValuesOf(filter, "released") ?? [];
  if (values.length) return values;
  return !seeded && !defaultIncludeUpcoming(settings) ? ["released"] : [];
}

/** The decision states the criteria name; null is every state. */
function sceneStatesOf(
  filter: ListFilterModel,
  settings: Record<string, unknown>,
  seeded: boolean
): string[] | null {
  const values = criterionValuesOf(filter, "scene_state") ?? [];
  if (values.length) return values;
  return seeded ? null : [defaultSceneState(settings)];
}

/** "The source has N · this window holds M · the filters leave K". */
function summaryText(total: number, fetched: number, shown: number): string {
  if (!fetched) return "";
  const parts = [t("sdl.scenes.search.total", { n: total || fetched })];
  if (total > fetched)
    parts.push(t("sdl.scenes.search.fetched", { n: fetched }));
  if (shown !== fetched) parts.push(t("sdl.scenes.search.shown", { n: shown }));
  return parts.join(t("sdl.general.joiner"));
}

export function SearchPane(props: {
  /** The mode row, which stays on screen whatever the list is doing. */
  modeTabs: unknown;
}): unknown {
  const data = state.d.search as SourceSearchResult | undefined;
  const error = state.err.search;
  const busy = state.loading.search === true;
  // The toolbar's quick controls draw one value each; the filters below still
  // apply the criterion the address names.
  const filterModel = filterFromPage(
    { criteria: state.criteria },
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

  const perPage = Math.min(pageSize(), MAX_STREAM_PAGE_SIZE);
  const choice = { key: state.sortKey, dir: state.sortDir };
  const rows = (data?.items ?? []) as unknown as SceneItem[];
  const today = localDateStr(new Date());
  // The window and the state the list is held to are the criteria's sets, not
  // the toolbar's one-word view of them: an upcoming-only window or a
  // two-state selection must keep every row it names. The window is at most
  // the source's 100 rows; the sort's marks are looked up once, not once per
  // comparison.
  const sorted = React.useMemo(() => {
    const model = filterFromPage(
      { criteria: state.criteria },
      FilmListFilterOptions
    );
    const releasedWindow = releaseWindowOf(model, settings, seeded);
    const sceneStates = sceneStatesOf(model, settings, seeded);
    const filtered = rows.filter(
      (item) =>
        releasedOk(item, releasedWindow, today) && stateOk(item, sceneStates)
    );
    const marks = new Map<string, number>();
    for (const item of filtered) {
      marks.set(
        sceneCardKey(item, 0),
        markedAt(String(item.endpoint), String(item.scene?.id ?? ""))
      );
    }
    return sortItems(
      filtered,
      { key: state.sortKey, dir: state.sortDir },
      (item) => marks.get(sceneCardKey(item, 0)) ?? 0
    );
  }, [
    rows,
    state.criteria,
    state.sortKey,
    state.sortDir,
    settings,
    seeded,
    today,
  ]);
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

  const list = useSceneList({
    page: currentPage,
    pages: totalPages,
    perPage,
    total: sorted.length,
    rowsOnPage: slice.length,
    loading: busy,
    turnTo: (next) => {
      pageActions().setPage?.(next);
      state.page = next;
    },
    repaint: () => pageActions().render(),
  });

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
        setPageSize(size);
        state.page = 1;
        pageActions().render();
      }}
      zoom={list.zoom}
      onZoom={list.setZoom}
      // The search asks the source, so the released window and the reader's
      // decisions are the only filters that mean anything here; cache-only
      // and the list source switch are not offered.
      showReleased
      releasedOnly={released.value}
      releasedFrozen={released.frozen}
      onReleasedOnly={(on) => pageActions().setIncludeUpcoming?.(!on)}
      sceneState={stateQuick.value ?? undefined}
      sceneStateFrozen={stateQuick.frozen}
      onSceneState={(next) => pageActions().setSceneState?.(next)}
      status={summary}
      sourceSwitch={<SceneSourceSwitch />}
    />
  );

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
  } else if (!data && error) {
    body = (
      <StatePanel
        kind="error"
        message={errText(error)}
        retry={() => {
          delete state.err.search;
          void pageActions().loadDataset?.("search", true);
        }}
      />
    );
  } else if (!data) {
    body = <StatePanel kind="loading" />;
  } else if (!sorted.length) {
    body = <StatePanel kind="empty" message={t("sdl.scenes.search.noMatch")} />;
  } else {
    body = (
      <SceneGrid zoom={list.zoom}>
        {slice.map((item, index) => (
          <DiscoverSceneCard key={sceneCardKey(item, index)} item={item} />
        ))}
      </SceneGrid>
    );
  }

  return (
    <>
      {props.modeTabs}
      <SceneListView {...list.viewProps} items={slice} toolbar={toolbar}>
        {body}
      </SceneListView>
    </>
  );
}
