/**
 * The Discover performers view: local performers with new releases, the
 * co-stars of the followed performers, or the source's trending and cached
 * performers.
 *
 * All four lists are aggregated, filtered, searched, ordered and paged by the
 * store (`performers.list`); this page asks for one window and draws it. It is
 * the films page's shape around performer cards: the mode tabs, a toolbar
 * (search, sort, page size, source, zoom), the index and a pager.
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
import { subLatest } from "./overview";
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
        void pageActions().loadDataset?.("performers", true);
      }}
      zoom={props.zoom}
      onZoom={props.onZoom}
      sourceSwitch={<SceneSourceSwitch />}
    />
  );
}

/** The card for one performer row, in the mode's own words. */
function cardFor(
  mode: string,
  row: PerformersListData["performers"][number],
  endpoint: string
): MiniCardOptions {
  noteImage(row.image, row.imageLocal);
  const href = appUrl(discoverPerformerPath(row.id, endpoint, "recent"));
  const base: MiniCardOptions = {
    name: row.name,
    image: row.image ?? undefined,
    stashId: row.id,
    href,
    gender: row.gender,
    birthDate: row.birthDate,
    country: row.country,
    sceneCount: row.sceneCount,
    inLibrary: row.inLibrary,
    state: row.state,
  };
  if (mode === "local") {
    return {
      ...base,
      sub: subLatest(row.newest || ""),
      badge: t("dp.overview.new", { n: row.sceneCount }),
      badgeTone: "new",
      // On this card the number is the new works: the page it opens lists
      // exactly them.
      sceneCountUrl: discoverPerformerPath(row.id, endpoint, "recent"),
      sceneCountTitle: t("dp.card.newWorks", { n: row.sceneCount }),
      imageCount: row.imageCount,
      localId: row.localId,
      onOpen: () => {
        window.location.assign(href);
      },
    };
  }
  if (mode === "co") {
    return {
      ...base,
      // The same portrait-and-name rows the scene card's performer popover
      // draws: the partners are followed performers, so their library
      // portraits and plugin pages are known.
      partners: row.coWith.map((entry) => ({
        name: entry.name,
        image: entry.image || undefined,
        href: discoverPerformerPath(entry.id, endpoint, "recent"),
      })),
      badge: t("dp.overview.coStar"),
      badgeTone: "co",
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
    };
  }
  if (mode === "hot") {
    return {
      ...base,
      badge: row.rank ? t("dp.overview.rank", { rank: row.rank }) : undefined,
      badgeTone: "rank",
      sceneCountTitle: t("dp.card.trendingScenes", { n: row.sceneCount }),
      onOpen: () => {
        pageActions().openPerformer({
          src: "hot",
          endpoint,
          stashId: row.id,
          name: row.name,
          image: row.image ?? undefined,
          sceneCount: row.sceneCount,
          rank: row.rank ?? undefined,
        });
      },
    };
  }
  return {
    ...base,
    sceneCountUrl: discoverPerformerPath(row.id, endpoint, "recent"),
    sceneCountTitle: t("dp.card.cachedScenes", { n: row.sceneCount }),
    onOpen: () => {
      pageActions().openPerformer({
        src: "cached",
        endpoint,
        stashId: row.id,
        name: row.name,
        image: row.image ?? undefined,
        sceneCount: row.sceneCount,
      });
    },
  };
}

export function PerformersView(): unknown {
  const data = state.d.performers as PerformersListData | undefined;
  const source = state.perfSource;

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
      onZoom={setZoom}
    />
  );

  const errors = state.err as Record<string, unknown>;
  if (!data) {
    const error = errors.performers;
    return (
      <>
        {tabs}
        {toolbar}
        {error ? (
          <StateBox
            kind="error"
            message={errText(error)}
            retry={() => retryDataset("performers")}
          />
        ) : (
          <StateBox kind="loading" message={loadingText()} />
        )}
      </>
    );
  }

  const endpoint = data.source.endpoint;
  // The store narrowed and ordered the list; the discovery filters stay here
  // until they move with the rest of the filter stack.
  const cards: MiniCardOptions[] = data.performers
    .filter((row) => genderMatches(row.gender, filter))
    .map((row) => cardFor(source, row, endpoint));

  const total = data.total;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(Math.max(1, state.page), totalPages);
  const emptyMessage =
    source === "local"
      ? t("dp.performers.empty.new")
      : source === "hot"
        ? t("dp.performers.empty.noHot")
        : source === "cached"
          ? t("dp.performers.empty.cached")
          : t("dp.performers.empty.none");
  const serverError = errors.performers;

  const changePage = (next: number): void => {
    pageActions().setPage?.(next);
    state.page = next;
    pageActions().render();
    void pageActions().loadDataset?.("performers", true);
  };

  return (
    <>
      {tabs}
      <SceneListView
        toolbar={toolbar}
        page={page}
        perPage={perPage}
        total={total}
        rowsOnPage={cards.length}
        loading={state.loading.performers === true}
        error={serverError ? errText(serverError) : null}
        onRetry={() => retryDataset("performers")}
        onPage={changePage}
      >
        {cards.length ? (
          <MiniGrid cards={cards} zoom={zoom} />
        ) : (
          <StateBox kind="empty" message={emptyMessage} />
        )}
      </SceneListView>
    </>
  );
}

/** Mounts the performers view into `container` (the content area, or a test). */
