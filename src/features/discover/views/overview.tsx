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
import { appUrl, discoverEntityPath, discoverPerformerPath } from "@/lib/url";
import { noteImage } from "@/lib/image-cache";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import {
  defaultPerformerFilter,
  genderMatches,
  type PerformerFilter,
} from "@/config/performer-filter";
import {
  OVERVIEW_LABEL,
  type OverviewType,
  parseOverviewLayout,
} from "@/config/overview-layout";
import { pageActions } from "../context";
import { DiscoverSceneCard, type SceneItem } from "../render/scene-cards";
import { SceneGrid } from "@/ui/scene-list";
import { dpSetPrefs, pageState as state } from "../state";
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

/** The subscription feed, as the scene and performer modules read it. */
interface SubscribedData {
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
    items: Array<{ scene?: { release_date?: string | null } }>;
    newest?: string;
  }>;
  linked?: Array<{ stashId: string }>;
  latest?: Array<{ scene?: { performers?: unknown[] } }>;
  source?: { endpoint?: string };
}

interface NewestData {
  items?: Array<{ scene?: unknown }>;
}

interface TrendingData {
  items?: Array<{ hasLocalPerformer?: boolean }>;
}

interface TrendingPerfData {
  performers?: unknown[];
  degraded?: boolean;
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

/** The subscribed performers that have something new. */
function RecentPerformers(props: { rows: number }): unknown {
  const data = state.d.subscribed as SubscribedData | undefined;
  const errors = state.err as Record<string, unknown>;
  const groups = (data?.actorsWithNew || []).filter(
    (group) => group.items.length > 0
  );
  let body: unknown;
  if (!data) {
    body = (
      <MissingData
        error={errors.subscribed}
        loading={loadingText()}
        retry={() => retryDataset("subscribed")}
      />
    );
  } else if (!groups.length) {
    const noLinked = !(data.linked || []).length;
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
    const cards: MiniCardOptions[] = groups
      .slice(0, prefetchLimit(props.rows))
      .map((group) => {
        const count = group.items.length;
        return {
          name: group.performer.name,
          image: group.performer.image,
          stashId: group.performer.stashId,
          href: appUrl(
            discoverPerformerPath(
              group.performer.stashId,
              data?.source?.endpoint,
              "recent"
            )
          ),
          gender: group.performer.gender,
          birthDate: group.performer.birthDate,
          country: group.performer.country,
          sub: subLatest(group.newest || ""),
          badge: t("dp.overview.new", { n: count }),
          badgeTone: "new",
          // The count is the new works, and it opens the page that lists them
          // (the performer's recent tab) rather than the library's whole list.
          sceneCount: count,
          sceneCountUrl: discoverPerformerPath(
            group.performer.stashId,
            data?.source?.endpoint,
            "recent"
          ),
          sceneCountTitle: t("dp.card.newWorks", { n: count }),
          imageCount: group.performer.imageCount,
          localId: group.performer.localId,
          // These groups come from the library snapshot, so the performer is in
          // the library by definition; the state is what the card marks.
          inLibrary: true,
          state: group.performer.state,
          onOpen: () => {
            pageActions().openPerfFilter(group);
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
          // The click stores "local" as the performers preference; the link
          // names it outright, so a new tab opens the same list.
          dpSetPrefs({ perfSrc: "local" });
          pageActions().switchView("performers");
        },
        "mode=local"
      )}
    >
      {body}
    </Section>
  );
}

/** Performers who appear in the subscribed performers' scenes. */
function CoStarPerformers(props: { rows: number }): unknown {
  const settings = usePluginSettings();
  const latest = state.d.subscribed as SubscribedData | undefined;
  const filter = defaultPerformerFilter(settings);
  let body: unknown;
  if (!latest) {
    body = <StateBox kind="loading" />;
  } else {
    const cards: MiniCardOptions[] = buildCoStars({
      includeLibrary: filter.lib,
    })
      .filter((coStar) => genderMatches(coStar.meta.gender, filter))
      .slice(0, prefetchLimit(props.rows))
      .map((coStar) => ({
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
        // The cloud says "not in the library"; the default library switch
        // decides whether library co-stars can appear here at all.
        inLibrary: coStar.meta.inLibrary === true,
        onOpen: () => {
          pageActions().openPerformer({
            src: "co",
            endpoint: coStar.meta.endpoint,
            stashId: coStar.meta.stashId,
            name: coStar.meta.name,
            image: coStar.meta.image,
            scenes: coStar.scenes,
            items: coStar.items,
            coWith: coStar.coWith,
          });
        },
      }));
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
          dpSetPrefs({ perfSrc: "co" });
          pageActions().switchView("performers");
        },
        "mode=co"
      )}
    >
      {body}
    </Section>
  );
}

/** The source's own trending performers. */
function TrendingPerformers(props: { rows: number }): unknown {
  const settings = usePluginSettings();
  const data = state.d.trendingPerf as TrendingPerfData | undefined;
  const filter = defaultPerformerFilter(settings);
  let body: unknown;
  if (!data) {
    body = <StateBox kind="loading" />;
  } else {
    const cards = trendingPerfCards({
      limit: prefetchLimit(props.rows),
      includeLibrary: filter.lib,
      gender: filter,
    });
    body = cards.length ? (
      <MiniGrid rows={props.rows} cards={cards} />
    ) : (
      <StateBox
        kind="empty"
        message={
          data.degraded
            ? t("dp.overview.empty.noTrendingList")
            : t("dp.overview.empty.noHotPerformers")
        }
      />
    );
  }
  return (
    <Section
      mod="performer.trending"
      title={t(OVERVIEW_LABEL["performer.trending"])}
      more={moreFor(
        "performers",
        () => {
          dpSetPrefs({ perfSrc: "hot" });
          pageActions().switchView("performers");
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

export interface CoStar {
  meta: {
    stashId: string;
    /** The source that id belongs to (lower-cased endpoint). */
    endpoint?: string;
    name: string;
    image: string;
    gender?: string | null;
    birthDate?: string | null;
    country?: string | null;
    /** Whether the library already has this performer. */
    inLibrary?: boolean;
  };
  scenes: number;
  items: unknown[];
  coWith: Array<{ name: string; n: number; image?: string; href?: string }>;
}

/**
 * Performers in the subscribed performers' scenes.
 *
 * `includeLibrary` adds the ones the library already has; the performers page
 * passes its page layer, the overview the saved default.
 */
export function buildCoStars(
  options: { includeLibrary?: boolean } = {}
): CoStar[] {
  const latest = state.d.subscribed as
    | {
        linked?: Array<{ stashId: string }>;
        actorsWithNew?: Array<{
          performer?: { stashId?: string; name?: string; image?: string };
          items?: Array<{
            endpoint?: string;
            scene?: {
              performers?: Array<{
                performer?: {
                  id?: string;
                  name?: string;
                  gender?: string | null;
                  birth_date?: string | null;
                  country?: string | null;
                  images?: Array<{ url?: string }>;
                };
              }>;
            };
          }>;
        }>;
      }
    | undefined;
  if (!latest?.linked) return [];
  const library: Record<string, true> = {};
  for (const performer of latest.linked)
    library[String(performer.stashId)] = true;

  const counts: Record<string, { n: number; items: unknown[] }> = {};
  const meta: Record<string, CoStar["meta"]> = {};
  const coWith: Record<
    string,
    Record<string, { name: string; n: number; image?: string; href?: string }>
  > = {};

  for (const group of latest.actorsWithNew || []) {
    // Remember who this co-star appeared with — "co-starred ×64" alone does
    // not say with whom.
    const sourceId = String(group.performer?.stashId || "");
    const sourceName = group.performer?.name || "";
    for (const item of group.items || []) {
      for (const entry of item.scene?.performers || []) {
        const performer = entry?.performer;
        if (!performer?.id) continue;
        const id = String(performer.id);
        const inLibrary = !!library[id];
        if (inLibrary && !options.includeLibrary) continue;
        if (!meta[id]) {
          meta[id] = {
            stashId: id,
            endpoint: item.endpoint,
            name: performer.name || "",
            image: performer.images?.[0]?.url || "",
            gender: performer.gender,
            birthDate: performer.birth_date,
            country: performer.country,
            inLibrary: inLibrary,
          };
        }
        if (!counts[id]) counts[id] = { n: 0, items: [] };
        const count = counts[id] as { n: number; items: unknown[] };
        count.n++;
        if (count.items.length < 12) count.items.push(item);
        let bucket = coWith[id];
        if (!bucket) {
          bucket = {};
          coWith[id] = bucket;
        }
        let withEntry = bucket[sourceId];
        if (!withEntry) {
          withEntry = {
            name: sourceName,
            n: 0,
            image: group.performer?.image || "",
            // The partner's own page in this plugin — the same destination the
            // scene card's performer popover links to.
            href: sourceId
              ? appUrl(discoverEntityPath("performer", sourceId, item.endpoint))
              : "",
          };
          bucket[sourceId] = withEntry;
        }
        withEntry.n++;
      }
    }
  }

  return Object.keys(counts)
    .map((id) => {
      const list = Object.values(coWith[id] || {}).sort((a, b) => b.n - a.n);
      return {
        meta: meta[id] as CoStar["meta"],
        scenes: (counts[id] as { n: number }).n,
        items: (counts[id] as { items: unknown[] }).items,
        coWith: list,
      };
    })
    .sort((a, b) => b.scenes - a.scenes);
}

/** The modal has the width for the full sentence. */
export function coStat(coStar: {
  coWith?: Array<{ name: string }>;
  scenes?: number;
}): string {
  const list = coStar.coWith || [];
  const scenes = coStar.scenes || 0;
  if (!list.length) return t("dp.overview.inScenes", { n: scenes });
  const name = list[0]?.name || "";
  if (list.length > 1) {
    return t("dp.overview.statMany", { name, n: scenes });
  }
  return t("dp.overview.statOne", { name, n: scenes });
}

/**
 * The trending performers, as card props.
 *
 * The rank is the position in the filtered list, so a hidden library
 * performer or a gender the reader filtered out does not leave a gap. The
 * overview passes the saved defaults; the performers page its page layer.
 */
export function trendingPerfCards(options: {
  limit?: number | null;
  includeLibrary?: boolean;
  gender?: PerformerFilter;
}): MiniCardOptions[] {
  const latest = state.d.subscribed as
    | { linked?: Array<{ stashId: string }> }
    | undefined;
  const trendingPerf = state.d.trendingPerf as
    | {
        source?: { endpoint?: string };
        performers?: Array<{
          stashId: string;
          name?: string;
          image?: string;
          imageLocal?: string | null;
          gender?: string | null;
          birthDate?: string | null;
          country?: string | null;
          sceneCount?: number;
        }>;
      }
    | undefined;
  if (!trendingPerf || !latest) return [];
  const library: Record<string, true> = {};
  for (const performer of latest.linked || []) {
    library[String(performer.stashId)] = true;
  }
  const out: MiniCardOptions[] = [];
  for (const performer of trendingPerf.performers || []) {
    const inLibrary = !!library[String(performer.stashId)];
    if (inLibrary && !options.includeLibrary) continue;
    if (options.gender && !genderMatches(performer.gender, options.gender)) {
      continue;
    }
    if (options.limit != null && out.length >= options.limit) break;
    const rank = out.length + 1;
    // The ranking read carries the cached file too, so a photo the plugin
    // already downloaded is used instead of the source URL.
    noteImage(performer.image, performer.imageLocal);
    out.push({
      name: performer.name,
      image: performer.image,
      stashId: performer.stashId,
      href: appUrl(
        discoverPerformerPath(performer.stashId, trendingPerf.source?.endpoint)
      ),
      gender: performer.gender,
      birthDate: performer.birthDate,
      country: performer.country,
      badge: t("dp.overview.rank", { rank }),
      badgeTone: "rank",
      sceneCount: performer.sceneCount,
      sceneCountTitle: t("dp.card.trendingScenes", {
        n: performer.sceneCount || 0,
      }),
      inLibrary: inLibrary,
      onOpen: () => {
        pageActions().openPerformer({
          src: "hot",
          endpoint: trendingPerf.source?.endpoint,
          stashId: performer.stashId,
          name: performer.name,
          image: performer.image,
          sceneCount: performer.sceneCount,
          rank,
        });
      },
    });
  }
  return out;
}
