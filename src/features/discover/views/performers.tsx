/**
 * The Discover performers view: local performers with new releases, co-stars
 * of the performers the reader subscribes to, or the source's trending list.
 *
 * It is the films page's shape around performer cards: the list's mode tabs,
 * a toolbar (search, the sort control, page size, source, zoom), the index and
 * a pager. The local list is aggregated, filtered, searched and paged by the
 * store (`performers.list`); the co-star and trending lists are derived from
 * the subscribed scenes in the browser and paged locally.
 */
import { t } from "@/lib/i18n";
import { noteImage } from "@/lib/image-cache";
import { appUrl, discoverPerformerPath } from "@/lib/url";
import { React } from "@/ui/react";
import {
  defaultPerformerDir,
  performerSortOptions,
  type PerformerSortKey,
} from "@/config/performer-route";
import {
  effectiveSceneState,
  type SceneStateFilter,
} from "@/config/scene-state";
import { effectiveIncludeUpcoming } from "@/config/released-preference";
import {
  effectivePerformerFilter,
  genderMatches,
  type PerformerFilter,
} from "@/config/performer-filter";
import { pageActions } from "../context";
import { dpPrefs, dpSetPrefs, pageState as state, toNum } from "../state";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { MiniGrid, type MiniCardOptions } from "../ui/mini-card";
import { PerformerFilterButtons } from "@/ui/performer-filters";
import { errText, loadingText, StateBox } from "../ui/status";
import { Tabs } from "../ui/tabs";
import { FilteredToolbar } from "@/ui/scene-list/toolbar";
import { SceneListView } from "@/ui/scene-list";
import { SceneSourceSwitch } from "../ui/scene-source-switch";
import { subLatest, trendingPerfCards } from "./overview";
import type { PerformersListData } from "../data/datasets";

function retryDataset(key: string): void {
  (state.err as Record<string, unknown>)[key] = null;
  pageActions().ensureData([key]);
}

/** The toolbar above the performer grid; the scene-only controls are hidden. */
function PerformerToolbar(props: {
  search: string;
  perPage: number;
  zoom: number;
  includeUpcoming: boolean;
  sceneState: SceneStateFilter;
  filter: PerformerFilter;
  libraryLocked: boolean;
  /** The list is paged by the store: a page-size change is a new read. */
  serverPaged: boolean;
  onZoom(zoom: number): void;
}): unknown {
  return (
    <FilteredToolbar
      search={props.search}
      onSearch={(query) => pageActions().setSearch?.(query)}
      // The lists are derived from the same scenes, so the scene filters are
      // the reader's to change here too.
      showReleased
      releasedOnly={!props.includeUpcoming}
      onReleasedOnly={(only) => pageActions().setIncludeUpcoming?.(!only)}
      filters={
        <PerformerFilterButtons
          filter={props.filter}
          libraryLocked={props.libraryLocked}
          onGender={(gender) => pageActions().setPerformerFilter?.({ gender })}
          onTrans={(trans) => pageActions().setPerformerFilter?.({ trans })}
          onLibrary={(lib) => pageActions().setPerformerFilter?.({ lib })}
        />
      }
      sceneState={props.sceneState}
      onSceneState={(next) => pageActions().setSceneState?.(next)}
      sortBy={state.perfSort}
      sortOptions={performerSortOptions()}
      onSortBy={(key) => {
        const next = key as PerformerSortKey;
        pageActions().setPerformerSort?.(next, defaultPerformerDir(next));
      }}
      sortDirection={state.perfSortDir}
      onSortDirection={(dir) =>
        pageActions().setPerformerSort?.(state.perfSort, dir)
      }
      perPage={props.perPage}
      onPerPage={(size) => {
        dpSetPrefs({ perPage: size });
        pageActions().setPage?.(1);
        pageActions().render();
        if (props.serverPaged) {
          void pageActions().loadDataset?.("performers", true);
        }
      }}
      zoom={props.zoom}
      onZoom={props.onZoom}
      sourceSwitch={<SceneSourceSwitch />}
    />
  );
}

export function PerformersView(): unknown {
  const latest = state.d.subscribed as
    | {
        actorsWithNew?: unknown[];
        linked?: Array<{ stashId: string }>;
        source?: { endpoint?: string };
      }
    | undefined;
  const trendingPerf = state.d.trendingPerf as
    | { performers?: unknown[]; degraded?: boolean }
    | undefined;
  const cachedPerf = state.d.cachedPerf as
    | {
        source?: { endpoint?: string };
        performers?: Array<{
          stashId: string;
          name?: string;
          image?: string | null;
          gender?: string | null;
          birthDate?: string | null;
          country?: string | null;
          sceneCount?: number;
          imageLocal?: string | null;
        }>;
      }
    | undefined;
  const localData = state.d.performers as PerformersListData | undefined;
  const source = state.perfSource;
  // The local and co-star lists are answered and paged by the store; the
  // other modes still derive their cards here and slice them locally.
  const serverPaged = source === "local" || source === "co";

  // The page's own mode row, in the films page's shape.
  const tabs = (
    <Tabs
      className="sdl-dp-modes"
      active={source}
      onSelect={(id) => pageActions().setPerformerMode?.(id as never)}
      // The mode is a query parameter on the performers view, so a new tab
      // opens that list.
      hrefFor={(id: string) =>
        pageActions().viewHref?.("performers", `mode=${id}`) ?? ""
      }
      entries={[
        { id: "local", label: t("dp.performers.tab.local") },
        { id: "co", label: t("dp.performers.tab.co") },
        { id: "hot", label: t("dp.performers.tab.hot") },
        { id: "cached", label: t("dp.performers.tab.cached") },
      ]}
    />
  );

  const [zoom, setZoom] = React.useState(1);
  const perPage = Math.max(1, toNum(dpPrefs().perPage, 40));
  const settings = usePluginSettings();
  // The performers are derived from the stored scenes, so the scene filters
  // answer here exactly as they do on the films page.
  const includeUpcoming = effectiveIncludeUpcoming(
    state.includeUpcoming,
    settings
  );
  const sceneState = effectiveSceneState(state.sceneState, settings);
  const filter = effectivePerformerFilter(
    {
      gender: state.perfGender,
      trans: state.perfTrans,
      lib: state.perfLib,
    },
    settings
  );
  const toolbar = (
    <PerformerToolbar
      search={state.search}
      perPage={perPage}
      zoom={zoom}
      includeUpcoming={includeUpcoming}
      sceneState={sceneState}
      filter={filter}
      libraryLocked={source === "local"}
      serverPaged={serverPaged}
      onZoom={setZoom}
    />
  );

  const errors = state.err as Record<string, unknown>;
  const needsTrending = source === "hot";
  const needsCached = source === "cached";
  const missing = serverPaged
    ? !localData
    : !latest ||
      (needsTrending && !trendingPerf) ||
      (needsCached && !cachedPerf);
  if (missing) {
    const key = serverPaged
      ? "performers"
      : needsTrending
        ? "trendingPerf"
        : needsCached
          ? "cachedPerf"
          : "subscribed";
    const error = errors[key];
    return (
      <>
        {tabs}
        {toolbar}
        {error ? (
          <StateBox
            kind="error"
            message={errText(error)}
            retry={() => retryDataset(key)}
          />
        ) : (
          <StateBox kind="loading" message={loadingText()} />
        )}
      </>
    );
  }

  const cards: MiniCardOptions[] = [];
  let emptyMessage = t("dp.performers.empty.none");

  if (source === "local" && localData) {
    emptyMessage = t("dp.performers.empty.new");
    const endpoint = localData.source.endpoint;
    for (const row of localData.performers) {
      // The store already searched and ordered the list; the discovery
      // filters stay here until they move with the rest of the filter stack.
      if (!genderMatches(row.gender, filter)) continue;
      const href = appUrl(discoverPerformerPath(row.id, endpoint, "recent"));
      cards.push({
        name: row.name,
        image: row.image ?? undefined,
        stashId: row.id,
        href,
        gender: row.gender,
        birthDate: row.birthDate,
        country: row.country,
        sub: subLatest(row.newest || ""),
        badge: t("dp.overview.new", { n: row.sceneCount }),
        badgeTone: "new",
        // On this card the count is the new works: that is what the reader is
        // looking at, and the page it opens lists exactly them.
        sceneCount: row.sceneCount,
        sceneCountUrl: discoverPerformerPath(row.id, endpoint, "recent"),
        sceneCountTitle: t("dp.card.newWorks", { n: row.sceneCount }),
        imageCount: row.imageCount,
        localId: row.localId,
        inLibrary: true,
        state: row.state,
        onOpen: () => {
          window.location.assign(href);
        },
      });
    }
  } else if (source === "co" && localData) {
    emptyMessage = t("dp.performers.empty.none");
    const endpoint = localData.source.endpoint;
    for (const row of localData.performers) {
      // The store narrowed the list; the discovery filters stay here until
      // they move with the rest of the filter stack.
      if (!genderMatches(row.gender, filter)) continue;
      // A source-only performer's photo is a box URL: use the cached file
      // when the plugin has one, and let the card's prefetch fetch the rest.
      noteImage(row.image, row.imageLocal);
      cards.push({
        name: row.name,
        image: row.image ?? undefined,
        stashId: row.id,
        href: appUrl(discoverPerformerPath(row.id, endpoint)),
        gender: row.gender,
        birthDate: row.birthDate,
        country: row.country,
        partners: row.coWith.map((entry) => ({ name: entry.name })),
        badge: t("dp.overview.coStar"),
        badgeTone: "co",
        sceneCount: row.sceneCount,
        inLibrary: row.inLibrary,
        onOpen: () => {
          pageActions().openPerformer({
            src: "co",
            endpoint,
            stashId: row.id,
            name: row.name,
            image: row.image ?? undefined,
            scenes: row.sceneCount,
            items: [],
            coWith: row.coWith.map((entry) => ({
              name: entry.name,
              n: entry.count,
            })),
          });
        },
      });
    }
  } else if (source === "hot") {
    // The source narrowed the ranking by the query already; filtering the
    // cards by name again would drop alias matches.
    cards.push(
      ...trendingPerfCards({ includeLibrary: filter.lib, gender: filter })
    );
    if (!cards.length && trendingPerf?.degraded) {
      emptyMessage = t("dp.performers.empty.noHot");
    }
  } else {
    // The cached list comes from the stored catalog; the search already
    // narrowed it at the server, so only the page filters run here.
    emptyMessage = t("dp.performers.empty.cached");
    const library = new Set(
      (latest?.linked || []).map((performer) => String(performer.stashId))
    );
    for (const performer of cachedPerf?.performers || []) {
      const inLibrary = library.has(performer.stashId);
      if (inLibrary && !filter.lib) continue;
      if (!genderMatches(performer.gender, filter)) continue;
      const endpoint = cachedPerf?.source?.endpoint;
      noteImage(performer.image, performer.imageLocal);
      cards.push({
        name: performer.name,
        image: performer.image ?? undefined,
        stashId: performer.stashId,
        href: appUrl(discoverPerformerPath(performer.stashId, endpoint)),
        gender: performer.gender,
        birthDate: performer.birthDate,
        country: performer.country,
        sceneCount: performer.sceneCount,
        sceneCountUrl: discoverPerformerPath(
          performer.stashId,
          endpoint,
          "recent"
        ),
        sceneCountTitle: t("dp.card.cachedScenes", {
          n: performer.sceneCount || 0,
        }),
        inLibrary,
        onOpen: () => {
          pageActions().openPerformer({
            src: "cached",
            endpoint,
            stashId: performer.stashId,
            name: performer.name,
            image: performer.image ?? undefined,
            sceneCount: performer.sceneCount,
          });
        },
      });
    }
  }

  const total = serverPaged && localData ? localData.total : cards.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(Math.max(1, state.page), totalPages);
  const start = (page - 1) * perPage;
  const slice = serverPaged ? cards : cards.slice(start, start + perPage);
  const serverError = serverPaged ? (errors.performers as unknown) : null;

  const changePage = (next: number): void => {
    pageActions().setPage?.(next);
    state.page = next;
    pageActions().render();
    if (serverPaged) void pageActions().loadDataset?.("performers", true);
  };

  return (
    <>
      {tabs}
      <SceneListView
        toolbar={toolbar}
        page={page}
        perPage={perPage}
        total={total}
        rowsOnPage={slice.length}
        loading={serverPaged && state.loading.performers === true}
        error={serverError ? errText(serverError) : null}
        onRetry={() => retryDataset("performers")}
        onPage={changePage}
      >
        {slice.length ? (
          <MiniGrid cards={slice} zoom={zoom} />
        ) : (
          <StateBox kind="empty" message={emptyMessage} />
        )}
      </SceneListView>
    </>
  );
}

/** Mounts the performers view into `container` (the content area, or a test). */
