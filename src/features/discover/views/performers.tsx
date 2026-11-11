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
import { discoverPerformerPath } from "@/lib/url";
import { React } from "@/ui/react";
import {
  defaultPerformerDir,
  performerSortOptions,
  type PerformerSortKey,
} from "@/config/performer-route";
import { pageActions } from "../context";
import { dpPrefs, dpSetPrefs, pageState as state, toNum } from "../state";
import { MiniGrid, type MiniCardOptions } from "../ui/mini-card";
import { errText, loadingText, StateBox } from "../ui/status";
import { Tabs } from "../ui/tabs";
import { FilteredToolbar } from "@/ui/filtered-toolbar";
import { SceneListView } from "@/ui/scene-list";
import { DrillSourceSwitch } from "../ui/drill-source-switch";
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
  onZoom(zoom: number): void;
}): unknown {
  return (
    <FilteredToolbar
      search={props.search}
      onSearch={(query) => pageActions().setSearch?.(query)}
      // A performer list has none of the scene filters.
      showReleased={false}
      releasedOnly
      onReleasedOnly={() => undefined}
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
      sourceSwitch={<DrillSourceSwitch />}
    />
  );
}

export function PerformersView(): unknown {
  const latest = state.d.latest as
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
        linked?: unknown[];
        source?: { endpoint?: string };
      }
    | undefined;
  const trendingPerf = state.d.trendingPerf as
    | { performers?: unknown[]; degraded?: boolean }
    | undefined;
  const source = state.perfSource;

  // The page's own mode row, in the films page's shape.
  const tabs = (
    <Tabs
      className="sdr-dp-modes"
      active={source}
      onSelect={(id) => pageActions().setPerformerMode?.(id as never)}
      entries={[
        { id: "local", label: t("dp.performers.tab.local") },
        { id: "co", label: t("dp.performers.tab.co") },
        { id: "hot", label: t("dp.performers.tab.hot") },
      ]}
    />
  );

  const [zoom, setZoom] = React.useState(1);
  const perPage = Math.max(1, toNum(dpPrefs().perPage, 40));
  const toolbar = (
    <PerformerToolbar
      search={state.search}
      perPage={perPage}
      zoom={zoom}
      onZoom={setZoom}
    />
  );

  const errors = state.err as Record<string, unknown>;
  const needsTrending = source === "hot";
  if (!latest || (needsTrending && !trendingPerf)) {
    const error = needsTrending ? errors.trendingPerf : errors.latest;
    return (
      <>
        {tabs}
        {toolbar}
        {error ? (
          <StateBox
            kind="error"
            message={errText(error)}
            retry={() =>
              retryDataset(needsTrending ? "trendingPerf" : "latest")
            }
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
      const count = group.items.length;
      cards.push({
        name,
        image: group.performer.image,
        stashId: group.performer.stashId,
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
    for (const coStar of buildCoStars()) {
      if (query && !coStar.meta.name.toLowerCase().includes(query)) continue;
      cards.push({
        name: coStar.meta.name,
        image: coStar.meta.image,
        stashId: coStar.meta.stashId,
        gender: coStar.meta.gender,
        birthDate: coStar.meta.birthDate,
        country: coStar.meta.country,
        partners: coStar.coWith,
        badge: t("dp.overview.coStar"),
        badgeTone: "co",
        sceneCount: coStar.scenes,
        inLibrary: false,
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
  } else {
    // The source narrowed the ranking by the query already; filtering the
    // cards by name again would drop alias matches.
    cards.push(...trendingPerfCards({}));
    if (!cards.length && trendingPerf?.degraded) {
      emptyMessage = t("dp.performers.empty.noHot");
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
