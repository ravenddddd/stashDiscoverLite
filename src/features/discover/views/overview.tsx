/**
 * The overview: the modules the reader kept, in the reader's order.
 *
 * The layout — which modules, in what order, how many rows each takes — is a
 * plugin setting (`config/overview-layout`), edited from the settings page.
 * Each module is a section with a heading, an optional "more" that opens the
 * matching view, and a body that is either a panel (loading / error / empty)
 * or a grid of cards.
 *
 * Only the grid's visible rows are trimmed: `prefetchLimit` builds enough
 * cards for the widest plausible layout, and `useRowTrim` hides the rest once
 * the real column count is known.
 */
import { t } from "@/lib/i18n";
import { appUrl, discoverPerformerPath } from "@/lib/url";
import { noteImage } from "@/lib/image-cache";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import type { PerformersListData } from "../data/datasets";
import {
  OVERVIEW_LABEL,
  type OverviewType,
  parseOverviewLayout,
} from "@/config/overview-layout";
import { pageActions } from "../context";
import { DiscoverSceneCard, type SceneItem } from "../render/scene-cards";
import { SceneGrid } from "@/ui/scene-list";
import { pageState as state } from "../state";
import { usePluginSettings } from "@/ui/use-plugin-settings";

import { MiniGrid, type MiniCardOptions } from "../ui/mini-card";
import { useRowTrim } from "../ui/row-trim";
import { errText, loadingText, prefetchLimit, StateBox } from "../ui/status";

// ─── Small pieces ─────────────────────────────────────────────────────────

/**
 * "newest <date>": the date is highlighted, and a catalog message cannot carry
 * markup, so the label and the span are composed here.
 */
export function subLatest(day: string): unknown {
  const value = String(day || "—").replace(/[<>&]/g, "");
  return (
    <>
      {t("dp.overview.newest")} <span className="sdl-dp-nw">{value}</span>
    </>
  );
}

function Section(props: {
  mod: string;
  title: string;
  /** The "more" action and the address it would open in another tab. */
  more?: { href: string; onOpen(): void };
  children?: unknown;
}): unknown {
  return (
    <section className="sdl-dp-sec" data-mod={props.mod}>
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
            {t("dp.overview.more")}
          </a>
        ) : null}
      </div>
      {props.children}
    </section>
  );
}

/** The dataset this module draws from, or the panel that stands in for it. */
function MissingData(props: {
  error: unknown;
  loading: string | null;
  retry: () => void;
}): unknown {
  return props.error ? (
    <StateBox kind="error" message={errText(props.error)} retry={props.retry} />
  ) : (
    <StateBox kind="loading" message={props.loading} />
  );
}

function EmptyBody(props: { message: string }): unknown {
  return (
    <div>
      <StateBox kind="empty" message={props.message} />
    </div>
  );
}

// ─── The modules ──────────────────────────────────────────────────────────

/** The subscription feed, as the scene module reads it. */
interface SubscribedData {
  latest?: Array<{ scene?: { performers?: unknown[] } }>;
}

interface NewestData {
  items?: Array<{ scene?: unknown }>;
}

interface TrendingData {
  items?: Array<{ hasLocalPerformer?: boolean }>;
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

/** The subscription feed's scenes: every new work from what is subscribed. */
function SubscribedScenes(props: { rows: number }): unknown {
  const trim = useRowTrim(props.rows);
  const data = state.d.subscribed as SubscribedData | undefined;
  const errors = state.err as Record<string, unknown>;
  const items = (data?.latest || []).slice(0, prefetchLimit(props.rows));
  return (
    <Section
      mod="scene.subscribed"
      title={t(OVERVIEW_LABEL["scene.subscribed"])}
      more={moreFor("subscribed", () => {
        pageActions().switchView("subscribed");
      })}
    >
      {!data ? (
        <MissingData
          error={errors.subscribed}
          loading={loadingText()}
          retry={() => retryDataset("subscribed")}
        />
      ) : !items.length ? (
        <EmptyBody message={t("dp.state.empty")} />
      ) : (
        <SceneGrid
          className="sdl-dp-grid sdl-module-grid"
          gridRef={(element) => {
            trim.current = element;
          }}
        >
          {(items as unknown as SceneItem[]).map((item, index) => (
            <DiscoverSceneCard
              key={`${String(item.endpoint)}:${String(item.scene?.id ?? index)}`}
              item={item}
            />
          ))}
        </SceneGrid>
      )}
    </Section>
  );
}

/** The source's own newest list. */
function LatestScenes(props: { rows: number }): unknown {
  const trim = useRowTrim(props.rows);
  const data = state.d.newest as NewestData | undefined;
  const errors = state.err as Record<string, unknown>;
  const items = (data?.items || []).slice(0, prefetchLimit(props.rows));
  return (
    <Section
      mod="scene.latest"
      title={t(OVERVIEW_LABEL["scene.latest"])}
      more={moreFor("newest", () => {
        pageActions().switchView("newest");
      })}
    >
      {!data ? (
        <MissingData
          error={errors.newest}
          loading={loadingText()}
          retry={() => retryDataset("newest")}
        />
      ) : !items.length ? (
        <EmptyBody message={t("dp.overview.empty.noUnowned")} />
      ) : (
        <SceneGrid
          className="sdl-dp-grid sdl-module-grid"
          gridRef={(element) => {
            trim.current = element;
          }}
        >
          {(items as unknown as SceneItem[]).map((item, index) => (
            <DiscoverSceneCard
              key={`${String(item.endpoint)}:${String(item.scene?.id ?? index)}`}
              item={item}
            />
          ))}
        </SceneGrid>
      )}
    </Section>
  );
}

/** The source's trending list. */
function TrendingScenes(props: { rows: number }): unknown {
  const trim = useRowTrim(props.rows);
  const data = state.d.trending as TrendingData | undefined;
  const errors = state.err as Record<string, unknown>;
  const items = (data?.items || []).slice(0, prefetchLimit(props.rows));
  return (
    <Section
      mod="scene.trending"
      title={t(OVERVIEW_LABEL["scene.trending"])}
      more={moreFor("trending", () => {
        pageActions().switchView("trending");
      })}
    >
      {!data ? (
        <MissingData
          error={errors.trending}
          loading={null}
          retry={() => retryDataset("trending")}
        />
      ) : !items.length ? (
        <EmptyBody message={t("dp.overview.empty.emptyList")} />
      ) : (
        <SceneGrid
          className="sdl-dp-grid sdl-module-grid"
          gridRef={(element) => {
            trim.current = element;
          }}
        >
          {(items as unknown as SceneItem[]).map((item, index) => (
            <DiscoverSceneCard
              key={`${String(item.endpoint)}:${String(item.scene?.id ?? index)}`}
              item={item}
            />
          ))}
        </SceneGrid>
      )}
    </Section>
  );
}

/** The subscription feed's performers that have something new. */
function RecentPerformers(props: { rows: number }): unknown {
  // The same `performers.list mode=local` the performers page's first tab
  // draws, at a module's height.
  const data = state.d.localStars as PerformersListData | undefined;
  const errors = state.err as Record<string, unknown>;
  const rows = data?.performers || [];
  let body: unknown;
  if (!data) {
    body = (
      <MissingData
        error={errors.localStars}
        loading={loadingText()}
        retry={() => retryDataset("localStars")}
      />
    );
  } else if (!rows.length) {
    // `linked` tells "this source follows nobody" apart from "nobody has new
    // works yet"; the list itself cannot say which.
    const noLinked = data.linked === 0;
    body = (
      <EmptyBody
        message={
          noLinked
            ? t("dp.overview.empty.noLinked")
            : t("dp.overview.empty.noNew")
        }
      />
    );
  } else {
    const cards: MiniCardOptions[] = rows
      .slice(0, prefetchLimit(props.rows))
      .map((row) => {
        noteImage(row.image, row.imageLocal);
        return {
          name: row.name,
          image: row.image ?? undefined,
          stashId: row.id,
          href: appUrl(
            discoverPerformerPath(row.id, data.source.endpoint, "recent")
          ),
          gender: row.gender,
          birthDate: row.birthDate,
          country: row.country,
          sub: subLatest(row.newest || ""),
          badge: t("dp.overview.new", { n: row.sceneCount }),
          badgeTone: "new",
          // The count is the new works, and it opens the page that lists them
          // (the performer's recent tab) rather than the library's whole list.
          sceneCount: row.sceneCount,
          sceneCountUrl: discoverPerformerPath(
            row.id,
            data.source.endpoint,
            "recent"
          ),
          sceneCountTitle: t("dp.card.newWorks", { n: row.sceneCount }),
          localId: row.localId,
          // The local list is the library's own performers, so the card is in
          // the library by definition; the state is what it marks.
          inLibrary: true,
          state: row.state,
          onOpen: () => {
            // The group only carries who this is; the panel loads the works
            // itself, and lands on the recent tab this card counted.
            pageActions().openPerfFilter(
              {
                performer: {
                  stashId: row.id,
                  localId: row.localId,
                  name: row.name,
                  image: row.image ?? undefined,
                },
                items: [],
                newest: row.newest,
                endpoint: data.source.endpoint,
              },
              "recent"
            );
          },
        };
      });
    body = <MiniGrid rows={props.rows} cards={cards} />;
  }
  return (
    <Section
      mod="performer.recent"
      title={t(OVERVIEW_LABEL["performer.recent"])}
      more={moreFor(
        "performers",
        () => {
          // The link names the mode outright, so a new tab opens the same
          // list; the click has to select it too (the view otherwise opens
          // whichever mode was last shown).
          pageActions().switchView("performers");
          pageActions().setPerformerMode?.("local");
        },
        "mode=local"
      )}
    >
      {body}
    </Section>
  );
}

/** Performers who co-star with the followed ones across the cached scenes. */
function CoStarPerformers(props: { rows: number }): unknown {
  const data = state.d.coStars as PerformersListData | undefined;
  const errors = state.err as Record<string, unknown>;
  let body: unknown;
  if (!data) {
    body = (
      <MissingData
        error={errors.coStars}
        loading={loadingText()}
        retry={() => retryDataset("coStars")}
      />
    );
  } else {
    const cards: MiniCardOptions[] = data.performers
      .slice(0, prefetchLimit(props.rows))
      .map((row) => {
        noteImage(row.image, row.imageLocal);
        return {
          name: row.name,
          image: row.image ?? undefined,
          stashId: row.id,
          href: appUrl(discoverPerformerPath(row.id, data.source.endpoint)),
          gender: row.gender,
          birthDate: row.birthDate,
          country: row.country,
          partners: row.coWith.map((entry) => ({
            name: entry.name,
            image: entry.image || undefined,
            href: discoverPerformerPath(
              entry.id,
              data.source.endpoint,
              "recent"
            ),
          })),
          badge: t("dp.overview.coStar"),
          badgeTone: "co",
          sceneCount: row.sceneCount,
          sceneCountTitle: t("dp.card.coScenes", { n: row.sceneCount }),
          // The cloud says "not in the library"; the default library switch
          // decides whether library co-stars can appear here at all.
          inLibrary: row.inLibrary,
          onOpen: () => {
            pageActions().openPerformer({
              src: "co",
              endpoint: data.source.endpoint,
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
      });
    body = cards.length ? (
      <MiniGrid rows={props.rows} cards={cards} />
    ) : (
      <StateBox kind="empty" message={t("dp.overview.empty.noCostars")} />
    );
  }
  return (
    <Section
      mod="performer.costars"
      title={t(OVERVIEW_LABEL["performer.costars"])}
      more={moreFor(
        "performers",
        () => {
          pageActions().switchView("performers");
          pageActions().setPerformerMode?.("co");
        },
        "mode=co"
      )}
    >
      {body}
    </Section>
  );
}

/** The source's own trending performers, as the store ranked them. */
function TrendingPerformers(props: { rows: number }): unknown {
  const data = state.d.hotStars as PerformersListData | undefined;
  const errors = state.err as Record<string, unknown>;
  let body: unknown;
  if (!data) {
    body = (
      <MissingData
        error={errors.hotStars}
        loading={loadingText()}
        retry={() => retryDataset("hotStars")}
      />
    );
  } else {
    const cards: MiniCardOptions[] = data.performers
      .slice(0, prefetchLimit(props.rows))
      .map((row) => {
        noteImage(row.image, row.imageLocal);
        return {
          name: row.name,
          image: row.image ?? undefined,
          stashId: row.id,
          href: appUrl(discoverPerformerPath(row.id, data.source.endpoint)),
          gender: row.gender,
          birthDate: row.birthDate,
          country: row.country,
          badge: row.rank
            ? t("dp.overview.rank", { rank: row.rank })
            : undefined,
          badgeTone: "rank" as const,
          sceneCount: row.sceneCount,
          sceneCountTitle: t("dp.card.trendingScenes", {
            n: row.sceneCount,
          }),
          inLibrary: row.inLibrary,
          onOpen: () => {
            pageActions().openPerformer({
              src: "hot",
              endpoint: data.source.endpoint,
              stashId: row.id,
              name: row.name,
              image: row.image ?? undefined,
              sceneCount: row.sceneCount,
              rank: row.rank ?? undefined,
            });
          },
        };
      });
    body = cards.length ? (
      <MiniGrid rows={props.rows} cards={cards} />
    ) : (
      <StateBox kind="empty" message={t("dp.overview.empty.noHotPerformers")} />
    );
  }
  return (
    <Section
      mod="performer.trending"
      title={t(OVERVIEW_LABEL["performer.trending"])}
      more={moreFor(
        "performers",
        () => {
          pageActions().switchView("performers");
          pageActions().setPerformerMode?.("hot");
        },
        "mode=hot"
      )}
    >
      {body}
    </Section>
  );
}

/** The module registry: the layout names a type, this draws it. */
const MODULE_BODIES: Record<
  OverviewType,
  (props: { rows: number }) => unknown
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
  const layout = parseOverviewLayout(settings.overviewLayout);
  if (!layout.length) {
    return (
      <div className="sdl-dp-secs-empty">{t("dp.overview.empty.layout")}</div>
    );
  }
  return (
    <>
      {layout.map((entry) => {
        const Body = MODULE_BODIES[entry.type];
        return <Body key={entry.type} rows={entry.rows} />;
      })}
    </>
  );
}

/** Mounts the overview into `container` (the content area, or a test). */

/** Clears one dataset's error and asks for a refetch. */
function retryDataset(key: string): void {
  (state.err as Record<string, unknown>)[key] = null;
  pageActions().ensureData([key]);
}

// ─── Co-stars and trending performers ─────────────────────────────────────
