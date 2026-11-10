/**
 * The overview: five modules in an order the reader controls.
 *
 * Each module is a section with a count, an optional "more" that opens the
 * matching view, and a body that is either a panel (loading / error / empty) or
 * a grid of cards. Trending and Upcoming can be paired into one row; pairing
 * shares the row count and keeps the two adjacent in the order.
 *
 * Only the grid's visible rows are trimmed: `prefetchLimit` builds enough
 * cards for the widest plausible layout, and `useRowTrim` hides the rest once
 * the real column count is known.
 */
import { t } from "@/lib/i18n";
import { discoverPerformerPath } from "@/lib/url";
import { noteImage } from "@/lib/image-cache";
import { faClock, faFire, faStar, faUsers, Icon } from "@/native/stash";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { SceneGrid, type SceneItem } from "../render/scene-cards";
import { dpSetPrefs, lookbackText, pageState as state } from "../state";

import { MiniGrid, type MiniCardOptions } from "../ui/mini-card";
import { useRowTrim } from "../ui/row-trim";
import { errText, loadingText, prefetchLimit, StateBox } from "../ui/status";

// ─── Module order and row counts (also used by the settings view) ─────────

export interface ModuleDef {
  id: string;
  label: string;
}

export const MODULE_DEFS: ModuleDef[] = [
  { id: "actors", label: "dp.overview.mod.actors" },
  { id: "latest", label: "dp.overview.mod.latest" },
  { id: "trending", label: "dp.overview.mod.trending" },
  { id: "performers", label: "dp.overview.mod.performers" },
];

const DEFAULT_ROWS: Record<string, number> = {
  actors: 1,
  latest: 2,
  trending: 1,
  performers: 1,
};

// ─── Small pieces ─────────────────────────────────────────────────────────

/**
 * "newest <date>": the date is highlighted, and a catalog message cannot carry
 * markup, so the label and the span are composed here.
 */
export function subLatest(day: string): unknown {
  const value = String(day || "—").replace(/[<>&]/g, "");
  return (
    <>
      {t("dp.overview.newest")} <span className="sdr-dp-nw">{value}</span>
    </>
  );
}

function Section(props: {
  mod: string;
  icon?: unknown;
  title: string;
  count?: string;
  more?: () => void;
  children?: unknown;
}): unknown {
  return (
    <section className="sdr-dp-sec" data-mod={props.mod}>
      <div className="sdr-dp-sec-head">
        <h2 className="sdr-dp-sec-title">
          {props.icon ? <Icon icon={props.icon} /> : null}
          <span>{props.title}</span>
        </h2>
        {props.count ? (
          <span className="sdr-dp-sec-count">{props.count}</span>
        ) : null}
        {props.more ? (
          <button
            type="button"
            className="sdr-dp-sec-more"
            onClick={props.more}
          >
            {t("dp.overview.more")}
          </button>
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

// ─── The view ─────────────────────────────────────────────────────────────

function Module(props: { id: string; rows: Record<string, number> }): unknown {
  const rows = props.rows;
  const trim = useRowTrim(rows[props.id]);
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
          };
          items: Array<{ scene?: { release_date?: string | null } }>;
          newest?: string;
        }>;
        linked?: Array<{ stashId: string }>;
        latest?: Array<{ scene: { performers?: unknown[] } }>;
        recentDays?: number;
        source?: { endpoint?: string };
      }
    | undefined;
  const trending = state.d.trending as
    | { items?: Array<{ hasLocalPerformer?: boolean }> }
    | undefined;
  // The newest module shows the source's own newest list, not the
  // subscription window (v22).
  const newest = state.d.newest as
    | { items?: Array<{ scene?: unknown }> }
    | undefined;
  const trendingPerf = state.d.trendingPerf as
    | { performers?: unknown[]; degraded?: boolean }
    | undefined;
  const errors = state.err as Record<string, unknown>;

  if (props.id === "actors") {
    const groups = (latest?.actorsWithNew || []).filter(
      (group) => group.items.length > 0
    );
    const sceneCount = groups.reduce(
      (total, group) => total + group.items.length,
      0
    );
    let body: unknown;
    if (!latest) {
      body = (
        <MissingData
          error={errors.latest}
          loading={loadingText()}
          retry={() => retryDataset("latest")}
        />
      );
    } else if (!groups.length) {
      const noLinked = !(latest.linked || []).length;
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
        .slice(0, (rows.actors as number) * 12)
        .map((group) => {
          const count = group.items.length;
          return {
            name: group.performer.name,
            image: group.performer.image,
            stashId: group.performer.stashId,
            gender: group.performer.gender,
            birthDate: group.performer.birthDate,
            country: group.performer.country,
            sub: subLatest(group.newest || ""),
            badge: t("dp.overview.new", { n: count }),
            // The count is the new works, and it opens the page that lists
            // them (the performer's recent tab) rather than the library's
            // whole scene list.
            sceneCount: count,
            sceneCountUrl: discoverPerformerPath(
              group.performer.stashId,
              latest?.source?.endpoint,
              "recent"
            ),
            sceneCountTitle: t("dp.card.newWorks", { n: count }),
            imageCount: group.performer.imageCount,
            localId: group.performer.localId,
            onOpen: () => {
              pageActions().openPerfFilter(group);
            },
          };
        });
      body = <MiniGrid rows={rows.actors as number} cards={cards} />;
    }
    return (
      <Section
        mod="actors"
        icon={faStar}
        title={t("dp.overview.mod.actors")}
        count={
          latest
            ? t("dp.overview.count.actors", {
                performers: groups.length,
                scenes: sceneCount,
                lookback: lookbackText(latest.recentDays ?? 0),
              })
            : ""
        }
        more={() => {
          dpSetPrefs({ perfSrc: "local" });
          pageActions().switchView("performers");
        }}
      >
        {body}
      </Section>
    );
  }

  if (props.id === "latest") {
    const items = (newest?.items || []).slice(
      0,
      prefetchLimit(rows.latest as number)
    );
    return (
      <Section
        mod="latest"
        icon={faClock}
        title={t("dp.overview.mod.latest")}
        count={
          newest
            ? t("dp.overview.count.latest", {
                n: (newest.items || []).length,
              })
            : ""
        }
        more={() => {
          pageActions().switchView("newest");
        }}
      >
        {!newest ? (
          <MissingData
            error={errors.newest}
            loading={loadingText()}
            retry={() => retryDataset("newest")}
          />
        ) : !items.length ? (
          <EmptyBody message={t("dp.overview.empty.noUnowned")} />
        ) : (
          <SceneGrid
            className="sdr-dp-grid"
            items={items as unknown as SceneItem[]}
            gridRef={trim}
          />
        )}
      </Section>
    );
  }

  if (props.id === "trending") {
    const items = (trending?.items || []).slice(
      0,
      prefetchLimit(rows.trending as number)
    );
    return (
      <Section
        mod="trending"
        icon={faFire}
        title={t("dp.overview.mod.trending")}
        count={trending ? t("dp.overview.count.trending") : ""}
        more={() => {
          pageActions().switchView("trending");
        }}
      >
        {!trending ? (
          <MissingData
            error={errors.trending}
            loading={null}
            retry={() => retryDataset("trending")}
          />
        ) : !items.length ? (
          <EmptyBody message={t("dp.overview.empty.emptyList")} />
        ) : (
          <SceneGrid
            className="sdr-dp-grid"
            items={items as unknown as SceneItem[]}
            options={{ inlib: true }}
            gridRef={trim}
          />
        )}
      </Section>
    );
  }

  // performers
  let body: unknown;
  if (!latest || !trendingPerf) {
    body = <StateBox kind="loading" />;
  } else {
    const limit = (rows.performers as number) * 12;
    const cards: MiniCardOptions[] = buildCoStars()
      .slice(0, limit)
      .map((coStar) => ({
        name: coStar.meta.name,
        image: coStar.meta.image,
        stashId: coStar.meta.stashId,
        gender: coStar.meta.gender,
        birthDate: coStar.meta.birthDate,
        country: coStar.meta.country,
        sub: coSub(coStar),
        badge: t("dp.overview.coStar"),
        sceneCount: coStar.scenes,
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
    cards.push(
      ...trendingPerfCards({
        limit: Math.max(0, limit - cards.length),
      })
    );
    body = cards.length ? (
      <MiniGrid rows={rows.performers as number} cards={cards} />
    ) : (
      <StateBox
        kind="empty"
        message={
          trendingPerf.degraded
            ? t("dp.overview.empty.noPerformersHot")
            : t("dp.overview.empty.noPerformers")
        }
      />
    );
  }
  return (
    <Section
      mod="performers"
      icon={faUsers}
      title={t("dp.overview.mod.performers")}
      count={t("dp.overview.count.performers")}
      more={() => {
        pageActions().switchView("performers");
      }}
    >
      {body}
    </Section>
  );
}

/** The overview, as one component. */
export function OverviewView(): unknown {
  // Fixed: the module order, visibility and row counts no longer have a
  // setting behind them; the defaults are the page.
  const rows: Record<string, number> = { ...DEFAULT_ROWS };
  const order = MODULE_DEFS.map((def) => def.id);
  const body: unknown[] = order.map((id) => (
    <Module key={id} id={id} rows={rows} />
  ));
  return <>{body}</>;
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
  };
  scenes: number;
  items: unknown[];
  coWith: Array<{ name: string; n: number }>;
}

/** Performers in the subscribed performers' scenes who are not in the library. */
export function buildCoStars(): CoStar[] {
  const latest = state.d.latest as
    | {
        linked?: Array<{ stashId: string }>;
        actorsWithNew?: Array<{
          performer?: { stashId?: string; name?: string };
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
    Record<string, { name: string; n: number }>
  > = {};

  for (const group of latest.actorsWithNew || []) {
    // Remember who this co-star appeared with — "co-starred ×64" alone does
    // not say with whom.
    const sourceId = String(group.performer?.stashId || "");
    const sourceName = group.performer?.name || "";
    for (const item of group.items || []) {
      for (const entry of item.scene?.performers || []) {
        const performer = entry?.performer;
        if (!performer?.id || library[String(performer.id)]) continue;
        const id = String(performer.id);
        if (!meta[id]) {
          meta[id] = {
            stashId: id,
            endpoint: item.endpoint,
            name: performer.name || "",
            image: performer.images?.[0]?.url || "",
            gender: performer.gender,
            birthDate: performer.birth_date,
            country: performer.country,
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
          withEntry = { name: sourceName, n: 0 };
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
    .sort((a, b) => b.scenes - a.scenes)
    .slice(0, 12);
}

/** "with A +2" — who the co-star appeared with, not just a count. */
export function coSub(coStar: CoStar): string {
  const list = coStar.coWith || [];
  if (!list.length) return t("dp.overview.coStar");
  const more = list.length - 1;
  const name = list[0]?.name || "";
  return more
    ? t("dp.overview.withMore", { name, n: more })
    : t("dp.overview.withOne", { name });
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

/** The trending performers the library does not have, as card props. */
export function trendingPerfCards(options: {
  limit?: number | null;
}): MiniCardOptions[] {
  const latest = state.d.latest as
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
  let rank = 0;
  for (const performer of trendingPerf.performers || []) {
    if (library[String(performer.stashId)]) continue;
    rank++;
    if (options.limit != null && out.length >= options.limit) continue;
    if (options.limit != null && rank > options.limit * 3) continue;
    // The ranking read carries the cached file too, so a photo the plugin
    // already downloaded is used instead of the source URL.
    noteImage(performer.image, performer.imageLocal);
    out.push({
      name: performer.name,
      image: performer.image,
      stashId: performer.stashId,
      gender: performer.gender,
      birthDate: performer.birthDate,
      country: performer.country,
      badge: t("dp.overview.rank", { rank }),
      sceneCount: performer.sceneCount,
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
