/**
 * The overview: the modules the reader kept, in the reader's order.
 *
 * The layout — which modules, in what order — is a plugin setting
 * (`config/overview-layout`), edited from the settings page. Each module is a
 * section with a heading, an optional "more" that opens the matching view,
 * and a body that is either a panel (loading / error / empty) or one window
 * of cards in Stash's own carousel, the way the native front page draws its
 * recommendation rows.
 */
import { t } from "@/lib/i18n";
import { appUrl, discoverPerformerPath } from "@/lib/url";
import { noteImage } from "@/lib/image-cache";
import { React } from "@/ui/react";
import type { PerformersListData } from "@/features/performers/data";
import {
  OVERVIEW_LABEL,
  type OverviewType,
  overviewTypeEnabled,
  parseOverviewLayout,
} from "@/config/overview-layout";
import { pageActions } from "@/features/core/context";
import type { PerformerSource } from "@/config/performer-list";
import { DiscoverSceneCard, type SceneItem } from "@/features/scene-card";
import { setPageDataset, usePageStore } from "@/features/core/state";
import { useSceneQuickFilters } from "@/features/core/list-binding";
import { useSceneStateFilteredItems } from "@/features/filter/decision-visibility";
import { seedSceneCriteria } from "@/features/filter/scene-criteria";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";

import type { PerformerCardOptions } from "@/ui/cards/performer-card";
import { useListItems } from "@/ui/scene-list/pager";
import { CardCarousel, PerformerCarousel } from "./carousel";
import { errText } from "@/lib/failure-text";
import { StatePanel } from "@/ui/scene-list/state-panel";

function Section(props: {
  mod: string;
  title: string;
  /** The "more" action and the address it would open in another tab. */
  more?: { href: string; onOpen(): void };
  children?: unknown;
}): unknown {
  return (
    <section className="sdl-dp-sec recommendation-row" data-mod={props.mod}>
      {/* Stash's own front-page row header, classes and all: the heading at
          1.25rem/600 in a bar with 15px of air, the action a plain link at the
          far end. Nothing here is styled as a plugin control — the row reads
          like the home page's. */}
      <div className="recommendation-row-head">
        <div>
          <h2>{props.title}</h2>
        </div>
        {props.more ? (
          // A real address, so a middle click or "open in new tab" works; a
          // plain click stays the page's own view switch (the way the cards
          // treat a modified click as the browser's).
          <a
            className="sdl-dp-sec-more"
            href={props.more.href || undefined}
            onClick={(event: {
              metaKey?: boolean;
              ctrlKey?: boolean;
              shiftKey?: boolean;
              altKey?: boolean;
              preventDefault(): void;
            }) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              ) {
                return;
              }
              event.preventDefault();
              props.more?.onOpen();
            }}
          >
            {t("native.view_all")}
          </a>
        ) : null}
      </div>
      {props.children}
    </section>
  );
}

/** The dataset this module draws from, or the panel that stands in for it. */
function MissingData(props: { error: unknown; retry: () => void }): unknown {
  return props.error ? (
    <StatePanel
      kind="error"
      message={errText(props.error)}
      retry={props.retry}
    />
  ) : (
    <StatePanel kind="loading" />
  );
}

function EmptyBody(props: { message?: string }): unknown {
  return (
    <div>
      <StatePanel kind="empty" message={props.message} />
    </div>
  );
}

/** A section's "more": a real address, and the page's own view switch. */
function moreFor(
  view: string,
  open: () => void,
  search = ""
): { href: string; onOpen(): void } {
  return {
    href: pageActions().viewHref?.(view, search) ?? "",
    onOpen: open,
  };
}

/** Clears one dataset's error and asks for a refetch. */
function retryDataset(key: string): void {
  setPageDataset(key, { error: undefined });
  pageActions().ensureData([key]);
}

interface SceneModuleProps {
  sceneModel: ListFilterModel;
}

/** The three source-backed scene modules; only these fields differ. */
function SceneModule(
  props: SceneModuleProps & {
    dataKey: "subscribed" | "newest" | "trending";
    mod: string;
    labelKey: string;
    view: string;
    emptyKey?: string;
  }
): unknown {
  const data = usePageStore((state) => state.datasets[props.dataKey]?.data) as
    | { items?: unknown[] }
    | undefined;
  const error = usePageStore((state) => state.datasets[props.dataKey]?.error);
  const items = useSceneStateFilteredItems(
    data?.items as SceneItem[] | undefined,
    props.sceneModel
  );
  useListItems(items);
  return (
    <Section
      mod={props.mod}
      title={t(props.labelKey)}
      more={moreFor(props.view, () => {
        pageActions().switchView(props.view);
      })}
    >
      {!data ? (
        <MissingData error={error} retry={() => retryDataset(props.dataKey)} />
      ) : !items.length ? (
        <EmptyBody message={props.emptyKey ? t(props.emptyKey) : undefined} />
      ) : (
        <CardCarousel count={items.length}>
          {items.map((item, index) => (
            <DiscoverSceneCard
              key={`${String(item.endpoint)}:${String(item.scene?.id ?? index)}`}
              item={item}
              zoom={1}
            />
          ))}
        </CardCarousel>
      )}
    </Section>
  );
}

/** The subscription feed's scenes: every new work from what is subscribed. */
function SubscribedScenes(props: SceneModuleProps): unknown {
  return (
    <SceneModule
      sceneModel={props.sceneModel}
      dataKey="subscribed"
      mod="scene.subscribed"
      labelKey={OVERVIEW_LABEL["scene.subscribed"]}
      view="subscribed"
    />
  );
}

/** The source's own newest list. */
function LatestScenes(props: SceneModuleProps): unknown {
  return (
    <SceneModule
      sceneModel={props.sceneModel}
      dataKey="newest"
      mod="scene.latest"
      labelKey={OVERVIEW_LABEL["scene.latest"]}
      view="newest"
    />
  );
}

/** The source's trending list. */
function TrendingScenes(props: SceneModuleProps): unknown {
  return (
    <SceneModule
      sceneModel={props.sceneModel}
      dataKey="trending"
      mod="scene.trending"
      labelKey={OVERVIEW_LABEL["scene.trending"]}
      view="trending"
    />
  );
}

/** The fields every performer card in this view shares. */
function performerCardBase(
  row: PerformersListData["performers"][number],
  endpoint: string,
  href: string
): PerformerCardOptions {
  noteImage(row.image, row.imageLocal);
  return {
    name: row.name,
    image: (row.libraryImage || row.image) ?? undefined,
    endpoint,
    stashId: row.id,
    href,
    gender: row.gender,
    birthDate: row.birthDate,
    country: row.country,
    inLibrary: row.inLibrary,
  };
}

/**
 * The performers page's "more", opened on one mode.
 *
 * The address names the mode, so a new tab opens the same list; a plain
 * click selects it too, since the view otherwise opens whichever mode was
 * last shown.
 */
function performerModeMore(mode: Exclude<PerformerSource, "cached">): {
  href: string;
  onOpen(): void;
} {
  return moreFor(
    "performers",
    () => {
      pageActions().switchView("performers");
      pageActions().setPerformerMode?.(mode);
    },
    `mode=${mode}`
  );
}

/** The subscription feed's performers that have something new. */
function RecentPerformers(): unknown {
  // The same `performers.list mode=local` the performers page's first tab
  // draws, at a module's height.
  const data = usePageStore((state) => state.datasets.localStars?.data) as
    | PerformersListData
    | undefined;
  const error = usePageStore((state) => state.datasets.localStars?.error);
  const cards = React.useMemo<PerformerCardOptions[]>(() => {
    if (!data) return [];
    return data.performers.map((row) => ({
      ...performerCardBase(
        row,
        data.source.endpoint,
        appUrl(discoverPerformerPath(row.id, data.source.endpoint, "recent"))
      ),
      sub: t("sdl.performers.card.popover.newest", {
        date: row.newest || "—",
      }),
      badge: t("sdl.performers.card.ribbon.new", { n: row.sceneCount }),
      badgeTone: "new",
      // The count is the new works, and it opens the page that lists them
      // (the performer's recent tab) rather than the library's whole list.
      sceneCount: row.sceneCount,
      sceneCountUrl: discoverPerformerPath(
        row.id,
        data.source.endpoint,
        "recent"
      ),
      sceneCountTitle: t("sdl.performers.card.popover.newWorks", {
        n: row.sceneCount,
      }),
      localId: row.localId,
      // The local list is the library's own performers, so the card is in
      // the library by definition; the state is what it marks.
      inLibrary: true,
      state: row.state,
      onOpen: () => {
        // The group only carries who this is; the panel loads the works
        // itself, and lands on the recent tab this card counted.
        pageActions().openPerformerFilter(
          {
            performer: {
              stashId: row.id,
              localId: row.localId,
              name: row.name,
              image: (row.libraryImage || row.image) ?? undefined,
            },
            items: [],
            newest: row.newest,
            endpoint: data.source.endpoint,
          },
          "recent"
        );
      },
    }));
  }, [data]);
  let body: unknown;
  if (!data) {
    body = (
      <MissingData error={error} retry={() => retryDataset("localStars")} />
    );
  } else if (!cards.length) {
    body = <EmptyBody />;
  } else {
    body = <PerformerCarousel cards={cards} />;
  }
  return (
    <Section
      mod="performer.recent"
      title={t(OVERVIEW_LABEL["performer.recent"])}
      more={performerModeMore("local")}
    >
      {body}
    </Section>
  );
}

/** The tab a co-star card opens. */
const CO_STARS_TAB = "costars" as const;

/** Performers who co-star with the followed ones across the cached scenes. */
function CoStarPerformers(): unknown {
  const data = usePageStore((state) => state.datasets.coStars?.data) as
    | PerformersListData
    | undefined;
  const error = usePageStore((state) => state.datasets.coStars?.error);
  const cards = React.useMemo<PerformerCardOptions[]>(() => {
    if (!data) return [];
    return data.performers.map((row) => ({
      // The base's inLibrary is the cloud the card shows; the default library
      // switch decides whether library co-stars can appear here at all.
      ...performerCardBase(
        row,
        data.source.endpoint,
        appUrl(
          discoverPerformerPath(row.id, data.source.endpoint, CO_STARS_TAB)
        )
      ),
      partners: row.coWith.map((entry) => ({
        name: entry.name,
        image: entry.image || undefined,
        href: discoverPerformerPath(entry.id, data.source.endpoint, "recent"),
      })),
      badge: t("sdl.performers.card.ribbon.coStar"),
      badgeTone: "co",
      sceneCount: row.sceneCount,
      sceneCountTitle: t("sdl.performers.card.popover.coScenes", {
        n: row.sceneCount,
      }),
      onOpen: () => {
        pageActions().openPerformer(
          {
            endpoint: data.source.endpoint,
            stashId: row.id,
            name: row.name,
            image: (row.libraryImage || row.image) ?? undefined,
            items: [],
          },
          CO_STARS_TAB
        );
      },
    }));
  }, [data]);
  let body: unknown;
  if (!data) {
    body = <MissingData error={error} retry={() => retryDataset("coStars")} />;
  } else {
    body = cards.length ? <PerformerCarousel cards={cards} /> : <EmptyBody />;
  }
  return (
    <Section
      mod="performer.costars"
      title={t(OVERVIEW_LABEL["performer.costars"])}
      more={performerModeMore("co")}
    >
      {body}
    </Section>
  );
}

/** The tab a trending card opens. */
const TRENDING_TAB = "hot" as const;

/** The source's own trending performers, as the store ranked them. */
function TrendingPerformers(): unknown {
  const data = usePageStore((state) => state.datasets.hotStars?.data) as
    | PerformersListData
    | undefined;
  const error = usePageStore((state) => state.datasets.hotStars?.error);
  const cards = React.useMemo<PerformerCardOptions[]>(() => {
    if (!data) return [];
    return data.performers.map((row) => ({
      ...performerCardBase(
        row,
        data.source.endpoint,
        appUrl(
          discoverPerformerPath(row.id, data.source.endpoint, TRENDING_TAB)
        )
      ),
      badge: row.rank
        ? t("sdl.performers.card.ribbon.rank", { rank: row.rank })
        : undefined,
      badgeTone: "rank" as const,
      sceneCount: row.sceneCount,
      sceneCountTitle: t("sdl.performers.card.popover.trendingScenes", {
        n: row.sceneCount,
      }),
      onOpen: () => {
        pageActions().openPerformer(
          {
            endpoint: data.source.endpoint,
            stashId: row.id,
            name: row.name,
            image: (row.libraryImage || row.image) ?? undefined,
          },
          TRENDING_TAB
        );
      },
    }));
  }, [data]);
  let body: unknown;
  if (!data) {
    body = <MissingData error={error} retry={() => retryDataset("hotStars")} />;
  } else {
    body = cards.length ? <PerformerCarousel cards={cards} /> : <EmptyBody />;
  }
  return (
    <Section
      mod="performer.trending"
      title={t(OVERVIEW_LABEL["performer.trending"])}
      more={performerModeMore("hot")}
    >
      {body}
    </Section>
  );
}

/** The module registry: the layout names a type, this draws it. */
const MODULE_BODIES: Record<
  OverviewType,
  (props: SceneModuleProps) => unknown
> = {
  "scene.subscribed": SubscribedScenes,
  "scene.latest": LatestScenes,
  "scene.trending": TrendingScenes,
  "performer.recent": RecentPerformers,
  "performer.costars": CoStarPerformers,
  "performer.trending": TrendingPerformers,
};

/** The overview, as one component: the reader's layout, in the reader's order. */
export function OverviewView(): unknown {
  const settings = usePluginSettings();
  const quick = useSceneQuickFilters(settings);
  const sceneModel = quick.seeded
    ? quick.model
    : seedSceneCriteria(quick.model, quick.defaults);
  const layout = parseOverviewLayout(settings.overviewLayout).filter((entry) =>
    overviewTypeEnabled(entry.type, settings)
  );
  if (!layout.length) {
    return (
      <div className="sdl-dp-secs-empty text-muted">
        {t("sdl.overview.empty.layout")}
      </div>
    );
  }
  return (
    <>
      {layout.map((entry) => {
        const Body = MODULE_BODIES[entry.type];
        return <Body key={entry.type} sceneModel={sceneModel} />;
      })}
    </>
  );
}
