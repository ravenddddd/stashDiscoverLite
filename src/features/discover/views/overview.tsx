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
import { appUrl, discoverEntityPath, discoverPerformerPath } from "@/lib/url";
import { noteImage } from "@/lib/image-cache";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import {
  defaultPerformerFilter,
  genderMatches,
  type PerformerFilter,
} from "@/config/performer-filter";
import { pageActions } from "../context";
import { SceneGrid, type SceneItem } from "../render/scene-cards";
import { dpSetPrefs, pageState as state } from "../state";
import { usePluginSettings } from "@/ui/use-plugin-settings";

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
  { id: "subscribed", label: "dp.overview.mod.latest" },
  { id: "trending", label: "dp.overview.mod.trending" },
  { id: "performers", label: "dp.overview.mod.performers" },
];

const DEFAULT_ROWS: Record<string, number> = {
  actors: 1,
  subscribed: 2,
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

// ─── The view ─────────────────────────────────────────────────────────────

function Module(props: { id: string; rows: Record<string, number> }): unknown {
  const rows = props.rows;
  const trim = useRowTrim(rows[props.id]);
  // The performers module follows the saved filter defaults, not any page's
  // address: the overview is not the performers page.
  const settings = usePluginSettings();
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
    let body: unknown;
    if (!latest) {
      body = (
        <MissingData
          error={errors.subscribed}
          loading={loadingText()}
          retry={() => retryDataset("subscribed")}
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
            href: appUrl(
              discoverPerformerPath(
                group.performer.stashId,
                latest?.source?.endpoint,
                "recent"
              )
            ),
            gender: group.performer.gender,
            birthDate: group.performer.birthDate,
            country: group.performer.country,
            sub: subLatest(group.newest || ""),
            badge: t("dp.overview.new", { n: count }),
            badgeTone: "new",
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
            // These groups come from the library snapshot, so the performer is
            // in the library by definition; the state is what the card marks.
            inLibrary: true,
            state: group.performer.state,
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
        title={t("dp.overview.mod.actors")}
        more={{
          // The click stores "local" as the performers preference; the link
          // names it outright, so a new tab opens the same list.
          href: pageActions().viewHref?.("performers", "mode=local") ?? "",
          onOpen: () => {
            dpSetPrefs({ perfSrc: "local" });
            pageActions().switchView("performers");
          },
        }}
      >
        {body}
      </Section>
    );
  }

  if (props.id === "subscribed") {
    const items = (newest?.items || []).slice(
      0,
      prefetchLimit(rows.subscribed as number)
    );
    return (
      <Section
        mod="subscribed"
        title={t("dp.overview.mod.latest")}
        more={{
          href: pageActions().viewHref?.("newest") ?? "",
          onOpen: () => {
            pageActions().switchView("newest");
          },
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
            className="sdl-dp-grid sdl-module-grid"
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
        title={t("dp.overview.mod.trending")}
        more={{
          href: pageActions().viewHref?.("trending") ?? "",
          onOpen: () => {
            pageActions().switchView("trending");
          },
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
            className="sdl-dp-grid sdl-module-grid"
            items={items as unknown as SceneItem[]}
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
    const filter = defaultPerformerFilter(settings);
    const limit = (rows.performers as number) * 12;
    const cards: MiniCardOptions[] = buildCoStars({
      includeLibrary: filter.lib,
    })
      .filter((coStar) => genderMatches(coStar.meta.gender, filter))
      .slice(0, limit)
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
    cards.push(
      ...trendingPerfCards({
        limit: Math.max(0, limit - cards.length),
        includeLibrary: filter.lib,
        gender: filter,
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
      title={t("dp.overview.mod.performers")}
      more={{
        href: pageActions().viewHref?.("performers") ?? "",
        onOpen: () => {
          pageActions().switchView("performers");
        },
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
