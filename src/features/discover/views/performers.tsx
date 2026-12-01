/**
 * The Discover performers view: local performers with new releases, co-stars
 * of the performers the reader subscribes to, or the source's trending list.
 *
 * It is the films page's shape around performer cards: the list's mode tabs,
 * a toolbar (search, the sort control, page size, source, zoom), the index and
 * a pager. The three lists are read whole, so the paging is local; the search
 * is a page layer that narrows the reads at the server.
 */
import { t } from "@/lib/i18n";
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
import { buildCoStars, subLatest, trendingPerfCards } from "./overview";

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
        actorsWithNew?: Array<{
          performer: {
            name: string;
            image?: string;
            stashId: string;
            sceneCount?: number;
            imageCount?: number;
            localId?: string | null;
            gender?: string | null;
            birthDate?: string | null;
            country?: string | null;
            /** The local record's state; the card wears it as a mark. */
            state?: "subscribed" | "ignored" | null;
          };
          items: unknown[];
          newest?: string;
        }>;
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
        }>;
      }
    | undefined;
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
      onZoom={setZoom}
    />
  );

  const errors = state.err as Record<string, unknown>;
  const needsTrending = source === "hot";
  const needsCached = source === "cached";
  if (
    !latest ||
    (needsTrending && !trendingPerf) ||
    (needsCached && !cachedPerf)
  ) {
    const key = needsTrending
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

  const query = state.search.trim().toLowerCase();
  const cards: MiniCardOptions[] = [];
  let emptyMessage = t("dp.performers.empty.none");

  if (source === "local") {
    emptyMessage = t("dp.performers.empty.new");
    for (const group of latest.actorsWithNew || []) {
      const name = group.performer.name || "";
      if (query && !name.toLowerCase().includes(query)) continue;
      // The local list is the library's own performers, so the library switch
      // is a fact here; only the gender filter narrows it.
      if (!genderMatches(group.performer.gender, filter)) continue;
      const count = group.items.length;
      cards.push({
        name,
        image: group.performer.image,
        stashId: group.performer.stashId,
        href: appUrl(
          discoverPerformerPath(
            group.performer.stashId,
            latest.source?.endpoint,
            "recent"
          )
        ),
        gender: group.performer.gender,
        birthDate: group.performer.birthDate,
        country: group.performer.country,
        sub: subLatest(group.newest || ""),
        badge: t("dp.overview.new", { n: count }),
        badgeTone: "new",
        // On this card the count is the new works: that is what the reader is
        // looking at, and the page it opens lists exactly them.
        sceneCount: count,
        sceneCountUrl: discoverPerformerPath(
          group.performer.stashId,
          latest.source?.endpoint,
          "recent"
        ),
        sceneCountTitle: t("dp.card.newWorks", { n: count }),
        imageCount: group.performer.imageCount,
        localId: group.performer.localId,
        inLibrary: true,
        state: group.performer.state,
        onOpen: () => {
          pageActions().openPerfFilter(group);
        },
      });
    }
  } else if (source === "co") {
    for (const coStar of buildCoStars({ includeLibrary: filter.lib })) {
      if (query && !coStar.meta.name.toLowerCase().includes(query)) continue;
      if (!genderMatches(coStar.meta.gender, filter)) continue;
      cards.push({
        name: coStar.meta.name,
        image: coStar.meta.image,
        stashId: coStar.meta.stashId,
        href: appUrl(
          discoverPerformerPath(coStar.meta.stashId, coStar.meta.endpoint)
        ),
        gender: coStar.meta.gender,
        birthDate: coStar.meta.birthDate,
        country: coStar.meta.country,
        partners: coStar.coWith,
        badge: t("dp.overview.coStar"),
        badgeTone: "co",
        sceneCount: coStar.scenes,
        inLibrary: coStar.meta.inLibrary === true,
        onOpen: () => {
          pageActions().openPerformer({
            src: "co",
            stashId: coStar.meta.stashId,
            name: coStar.meta.name,
            image: coStar.meta.image,
            scenes: coStar.scenes,
            items: coStar.items,
            coWith: coStar.coWith,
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
      (latest.linked || []).map((performer) => String(performer.stashId))
    );
    for (const performer of cachedPerf?.performers || []) {
      const inLibrary = library.has(performer.stashId);
      if (inLibrary && !filter.lib) continue;
      if (!genderMatches(performer.gender, filter)) continue;
      const endpoint = cachedPerf?.source?.endpoint;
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

  const totalPages = Math.max(1, Math.ceil(cards.length / perPage));
  const page = Math.min(Math.max(1, state.page), totalPages);
  const start = (page - 1) * perPage;
  const slice = cards.slice(start, start + perPage);

  return (
    <>
      {tabs}
      <SceneListView
        toolbar={toolbar}
        page={page}
        perPage={perPage}
        total={cards.length}
        rowsOnPage={slice.length}
        onPage={(next) => pageActions().setPage?.(next)}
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
