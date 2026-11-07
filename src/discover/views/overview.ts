/**
 * The overview: six modules in an order the reader controls.
 *
 * Each module is a section with a count, an optional "more" that opens the
 * matching view, and a body that is either a panel (loading / error / empty) or
 * a grid of cards. Trending and Upcoming can be paired into one row; pairing
 * shares the row count and keeps the two adjacent in the order.
 */
import { t } from "@/lib/i18n";
import { pageActions } from "../context";
import { sceneGrid } from "../render/scene-grid";
import {
  capPerActor,
  capPerStudio,
  dpPrefs,
  dpSetPrefs,
  lookbackText,
  notifyItems,
  notifyNewest,
  pageState as state,
} from "../state";
import { followHas } from "../stores";
import { el, icons as I } from "../ui/dom";
import { miniPerfCard } from "../ui/mini-card";
import {
  errText,
  loadingText,
  prefetchLimit,
  stateBox,
  trimRows,
} from "../ui/status";

// ─── Module order and row counts (also used by the settings view) ─────────

export interface ModuleDef {
  id: string;
  label: string;
}

export const MODULE_DEFS: ModuleDef[] = [
  { id: "actors", label: "dp.overview.mod.actors" },
  { id: "latest", label: "dp.overview.mod.latest" },
  { id: "trending", label: "dp.overview.mod.trending" },
  { id: "preview", label: "dp.overview.mod.preview" },
  { id: "studios", label: "dp.overview.mod.studios" },
  { id: "performers", label: "dp.overview.mod.performers" },
];

const DEFAULT_ROWS: Record<string, number> = {
  actors: 1,
  latest: 2,
  trending: 1,
  preview: 1,
  studios: 1,
  performers: 1,
};

/** The stored order, with missing modules appended and unknown ids dropped. */
export function moduleOrder(): string[] {
  const prefs = dpPrefs();
  const order = Array.isArray(prefs.order)
    ? (prefs.order as string[]).slice()
    : [];
  for (const def of MODULE_DEFS) {
    if (!order.includes(def.id)) order.push(def.id);
  }
  const known: Record<string, true> = {};
  for (const def of MODULE_DEFS) known[def.id] = true;
  return order.filter((id) => known[id]);
}

export function moduleShown(id: string): boolean {
  const modules = dpPrefs().modules as Record<string, unknown> | undefined;
  return !(modules && modules[id] === false);
}

export function overviewRows(): Record<string, number> {
  const prefs = dpPrefs();
  const rows: Record<string, number> = { ...DEFAULT_ROWS };
  if (prefs.rows && typeof prefs.rows === "object") {
    const stored = prefs.rows as Record<string, unknown>;
    for (const key of Object.keys(rows)) {
      const value = Number.parseInt(String(stored[key] ?? ""), 10);
      if (value >= 1 && value <= 3) rows[key] = value;
    }
  }
  // Paired modules share one row count.
  if (mergeTrendPreview()) rows.preview = rows.trending as number;
  return rows;
}

export function moveModule(id: string, direction: number): void {
  const order = moduleOrder();
  const from = order.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= order.length) return;
  const swapped = order[from];
  order[from] = order[to] as string;
  order[to] = swapped as string;
  dpSetPrefs({ order });
  pageActions().render();
}

/** Trending and Upcoming move as one unit when they are paired. */
export function pairAdjacentOrder(a: string, b: string): string[] {
  const order = moduleOrder();
  const ia = order.indexOf(a);
  const ib = order.indexOf(b);
  if (ia < 0 || ib < 0 || Math.abs(ia - ib) === 1) return order;
  const first = ia < ib ? a : b;
  const second = first === a ? b : a;
  const rest = order.filter((id) => id !== second);
  rest.splice(rest.indexOf(first) + 1, 0, second);
  return rest;
}

export function moveModulePair(a: string, b: string, direction: number): void {
  const order = pairAdjacentOrder(a, b);
  const ia = order.indexOf(a);
  const ib = order.indexOf(b);
  if (ia < 0 || ib < 0) return;
  const start = Math.min(ia, ib);
  const end = Math.max(ia, ib);
  if (direction < 0) {
    if (start <= 0) return;
    const previous = order.splice(start - 1, 1)[0];
    if (previous) order.splice(end, 0, previous);
  } else {
    if (end >= order.length - 1) return;
    const next = order.splice(end + 1, 1)[0];
    if (next) order.splice(start, 0, next);
  }
  dpSetPrefs({ order });
  pageActions().render();
}

/** Whether trending and upcoming share a row (a setting; on by default). */
export function mergeTrendPreview(): boolean {
  return dpPrefs().mergeTrendPreview !== false;
}

// ─── Small pieces ─────────────────────────────────────────────────────────

/**
 * "newest <date>": the date is highlighted, and a catalog message cannot carry
 * markup, so the label and the span are composed here.
 */
export function subLatest(day: string): string {
  const value = String(day || "—").replace(/[<>&]/g, "");
  return `${t("dp.overview.newest")} <span class="sdr-dp-nw">${value}</span>`;
}

interface SectionOptions {
  mod?: string;
  icon?: string;
  title: string;
  count?: string;
  more?: () => void;
}

function section(parent: HTMLElement, options: SectionOptions): HTMLElement {
  const node = el("section", "sdr-dp-sec");
  if (options.mod) node.setAttribute("data-mod", options.mod);
  const head = el("div", "sdr-dp-sec-head");
  head.appendChild(
    el(
      "h2",
      "sdr-dp-sec-title",
      `${options.icon || ""}<span>${options.title}</span>`
    )
  );
  if (options.count)
    head.appendChild(el("span", "sdr-dp-sec-count", options.count));
  if (options.more) {
    const more = el(
      "button",
      "sdr-dp-sec-more",
      t("dp.overview.more")
    ) as HTMLButtonElement;
    more.type = "button";
    more.addEventListener("click", options.more);
    head.appendChild(more);
  }
  node.appendChild(head);
  parent.appendChild(node);
  return node;
}

function sectionBody(
  sectionNode: HTMLElement,
  kind: "loading" | "error" | null | undefined,
  message?: string | null,
  retry?: (() => void) | null
): HTMLElement | null {
  if (kind) {
    sectionNode.appendChild(stateBox(kind, message, retry));
    return null;
  }
  const body = el("div");
  sectionNode.appendChild(body);
  return body;
}

// ─── The view ─────────────────────────────────────────────────────────────

export function renderOverview(content: HTMLElement): void {
  const rows = overviewRows();
  const order = moduleOrder().filter(moduleShown);
  let index = 0;
  while (index < order.length) {
    const id = order[index] as string;
    const next = order[index + 1];
    // Paired modules sit in one duo row. The row goes into the document first,
    // because the trim needs real layout to count columns.
    if (
      mergeTrendPreview() &&
      ((id === "trending" && next === "preview") ||
        (id === "preview" && next === "trending"))
    ) {
      const duo = el("div", "sdr-dp-duo");
      content.appendChild(duo);
      renderModule(id, duo, rows);
      renderModule(next as string, duo, rows);
      index += 2;
    } else {
      renderModule(id, content, rows);
      index++;
    }
  }
  if (!order.length) {
    content.appendChild(stateBox("empty", t("dp.overview.empty.allHidden")));
  }
}

export function renderModule(
  id: string,
  parent: HTMLElement,
  rows: Record<string, number>
): void {
  const latest = state.d.latest as
    | {
        actorsWithNew?: Array<{
          performer: { name: string; image?: string; stashId: string };
          items: Array<{ scene?: { release_date?: string | null } }>;
        }>;
        linked?: Array<{ stashId: string }>;
        latest?: Array<{ scene: { performers?: unknown[] } }>;
        preview?: unknown[];
        previewDays?: number;
        recentDays?: number;
      }
    | undefined;
  const trending = state.d.trending as
    | { items?: Array<{ hasLocalPerformer?: boolean }> }
    | undefined;
  const studios = state.d.studios as
    | {
        items?: unknown[];
        studioCount?: number;
      }
    | undefined;
  const trendingPerf = state.d.trendingPerf as
    | { performers?: unknown[]; degraded?: boolean }
    | undefined;
  const errors = state.err as Record<string, unknown>;

  if (id === "actors") {
    // Only performers with releases that count as new: with preview alerts
    // muted, a performer with previews alone drops out.
    const groups = (latest?.actorsWithNew || []).filter(
      (group) => notifyItems(group).length > 0
    );
    const sceneCount = groups.reduce(
      (total, group) => total + notifyItems(group).length,
      0
    );
    const sectionNode = section(parent, {
      icon: I.star,
      title: t("dp.overview.mod.actors"),
      mod: "actors",
      count: latest
        ? t("dp.overview.count.actors", {
            performers: groups.length,
            scenes: sceneCount,
            lookback: lookbackText(latest.recentDays ?? 0),
          })
        : "",
      more: () => {
        dpSetPrefs({ perfSrc: "local" });
        pageActions().switchView("performers");
      },
    });
    if (!latest) {
      sectionBody(
        sectionNode,
        errors.latest ? "error" : "loading",
        errors.latest ? errText(errors.latest) : loadingText(),
        () => retryDataset("latest")
      );
    } else if (!groups.length) {
      const noLinked = !(latest.linked || []).length;
      const body = sectionBody(sectionNode, null);
      body?.appendChild(
        stateBox(
          "empty",
          noLinked
            ? t("dp.overview.empty.noLinked")
            : (latest.actorsWithNew || []).length
              ? t("dp.overview.empty.previewMuted")
              : t("dp.overview.empty.noNew")
        )
      );
    } else {
      const grid = el("div", "sdr-dp-grid mini");
      for (const group of groups.slice(0, (rows.actors as number) * 12)) {
        const count = notifyItems(group).length;
        grid.appendChild(
          miniPerfCard({
            name: group.performer.name,
            image: group.performer.image,
            stashId: group.performer.stashId,
            sub: subLatest(notifyNewest(group)),
            badge: t("dp.overview.new", { n: count }),
            badgeTitle: t("dp.overview.new", { n: count }),
            heart: followHas(group.performer.stashId),
            onClick: () => pageActions().openPerfFilter(group),
          })
        );
      }
      sectionNode.appendChild(grid);
      trimRows(grid, rows.actors as number);
    }
    return;
  }

  if (id === "latest") {
    const sectionNode = section(parent, {
      icon: I.latest,
      title: t("dp.overview.mod.latest"),
      mod: "latest",
      count: latest
        ? t("dp.overview.count.latest", {
            n: (latest.latest || []).length,
            cap: capPerActor(),
          })
        : "",
      more: () => pageActions().switchView("latest"),
    });
    if (!latest) {
      sectionBody(
        sectionNode,
        errors.latest ? "error" : "loading",
        errors.latest ? errText(errors.latest) : loadingText(),
        () => retryDataset("latest")
      );
      return;
    }
    if (!(latest.latest || []).length) {
      sectionBody(sectionNode, null)?.appendChild(
        stateBox("empty", t("dp.overview.empty.noUnowned"))
      );
      return;
    }
    const grid = sceneGrid(
      (latest.latest || []).slice(
        0,
        prefetchLimit(rows.latest as number)
      ) as never
    );
    grid.classList.add("sdr-dp-grid");
    sectionNode.appendChild(grid);
    trimRows(grid, rows.latest as number);
    return;
  }

  if (id === "trending") {
    const sectionNode = section(parent, {
      icon: I.trending,
      title: t("dp.overview.mod.trending"),
      mod: "trending",
      count: trending ? t("dp.overview.count.trending") : "",
      more: () => pageActions().switchView("trending"),
    });
    if (!trending) {
      sectionBody(
        sectionNode,
        errors.trending ? "error" : "loading",
        errors.trending ? errText(errors.trending) : null,
        () => retryDataset("trending")
      );
      return;
    }
    if (!(trending.items || []).length) {
      sectionBody(sectionNode, null)?.appendChild(
        stateBox("empty", t("dp.overview.empty.emptyList"))
      );
      return;
    }
    const grid = sceneGrid(
      (trending.items || []).slice(
        0,
        prefetchLimit(rows.trending as number)
      ) as never,
      { inlib: true }
    );
    grid.classList.add("sdr-dp-grid");
    sectionNode.appendChild(grid);
    trimRows(grid, rows.trending as number);
    return;
  }

  if (id === "preview") {
    const sectionNode = section(parent, {
      icon: I.preview,
      title: t("dp.overview.mod.preview"),
      mod: "preview",
      count: latest
        ? t("dp.overview.count.preview", {
            days: latest.previewDays ?? 0,
            n: (latest.preview || []).length,
          })
        : "",
      more: () => {
        dpSetPrefs({ latestSub: "preview" });
        pageActions().switchView("latest");
      },
    });
    if (!latest) {
      sectionBody(
        sectionNode,
        errors.latest ? "error" : "loading",
        errors.latest ? errText(errors.latest) : loadingText(),
        () => retryDataset("latest")
      );
      return;
    }
    if (!(latest.preview || []).length) {
      sectionBody(sectionNode, null)?.appendChild(
        stateBox("empty", t("dp.overview.empty.noUpcoming"))
      );
      return;
    }
    const grid = sceneGrid(
      (latest.preview || []).slice(
        0,
        prefetchLimit(rows.preview as number)
      ) as never,
      { days: true }
    );
    grid.classList.add("sdr-dp-grid");
    sectionNode.appendChild(grid);
    trimRows(grid, rows.preview as number);
    return;
  }

  if (id === "studios") {
    const sectionNode = section(parent, {
      icon: I.studios,
      title: t("dp.overview.mod.studios"),
      mod: "studios",
      count: studios
        ? t("dp.overview.count.studios", {
            n: studios.studioCount || 0,
            cap: capPerStudio(),
          })
        : "",
      more: () => pageActions().switchView("studios"),
    });
    if (!studios) {
      sectionBody(
        sectionNode,
        errors.studios ? "error" : "loading",
        errors.studios ? errText(errors.studios) : null,
        () => retryDataset("studios")
      );
      return;
    }
    if (!(studios.items || []).length) {
      sectionBody(sectionNode, null)?.appendChild(
        stateBox(
          "empty",
          !studios.studioCount
            ? t("dp.overview.empty.noFavorites")
            : t("dp.overview.empty.noStudioNew")
        )
      );
      return;
    }
    const grid = sceneGrid(
      (studios.items || []).slice(
        0,
        prefetchLimit(rows.studios as number)
      ) as never
    );
    grid.classList.add("sdr-dp-grid");
    sectionNode.appendChild(grid);
    trimRows(grid, rows.studios as number);
    return;
  }

  if (id === "performers") {
    const sectionNode = section(parent, {
      icon: I.performers,
      title: t("dp.overview.mod.performers"),
      mod: "performers",
      count: t("dp.overview.count.performers"),
      more: () => pageActions().switchView("performers"),
    });
    if (!latest || !trendingPerf) {
      sectionBody(sectionNode, "loading", null);
      return;
    }
    const grid = el("div", "sdr-dp-grid mini");
    const limit = (rows.performers as number) * 12;
    for (const coStar of buildCoStars().slice(0, limit)) {
      grid.appendChild(
        miniPerfCard({
          name: coStar.meta.name,
          image: coStar.meta.image,
          stashId: coStar.meta.stashId,
          sub: coSub(coStar),
          badge: t("dp.overview.coStar"),
          badgeKind: "co",
          onClick: () =>
            pageActions().openPerfModal({
              src: "co",
              stashId: coStar.meta.stashId,
              name: coStar.meta.name,
              image: coStar.meta.image,
              scenes: coStar.scenes,
              items: coStar.items,
              coWith: coStar.coWith,
            }),
        })
      );
    }
    for (const card of trendingPerfMinis({
      limit: Math.max(0, limit - grid.children.length),
    })) {
      grid.appendChild(card);
    }
    if (!grid.children.length) {
      sectionNode.appendChild(
        stateBox(
          "empty",
          trendingPerf.degraded
            ? t("dp.overview.empty.noPerformersHot")
            : t("dp.overview.empty.noPerformers")
        )
      );
    } else {
      sectionNode.appendChild(grid);
      trimRows(grid, rows.performers as number);
    }
  }
}

/** Clears one dataset's error and asks for a refetch. */
function retryDataset(key: string): void {
  (state.err as Record<string, unknown>)[key] = null;
  pageActions().ensureData([key]);
}

// ─── Co-stars and trending performers ─────────────────────────────────────

export interface CoStar {
  meta: { stashId: string; name: string; image: string };
  scenes: number;
  items: unknown[];
  coWith: Array<{ name: string; n: number }>;
}

/** Performers in the followed performers' scenes who are not in the library. */
export function buildCoStars(): CoStar[] {
  const latest = state.d.latest as
    | {
        linked?: Array<{ stashId: string }>;
        actorsWithNew?: Array<{
          performer?: { stashId?: string; name?: string };
          items?: Array<{
            scene?: {
              performers?: Array<{
                performer?: {
                  id?: string;
                  name?: string;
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
            name: performer.name || "",
            image: performer.images?.[0]?.url || "",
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

/** The trending list, minus anyone already in the library. */
export function trendingPerfMinis(options: {
  limit?: number | null;
}): HTMLElement[] {
  const latest = state.d.latest as
    | { linked?: Array<{ stashId: string }> }
    | undefined;
  const trendingPerf = state.d.trendingPerf as
    | {
        performers?: Array<{
          stashId: string;
          name?: string;
          image?: string;
          sceneCount?: number;
        }>;
      }
    | undefined;
  if (!trendingPerf || !latest) return [];
  const library: Record<string, true> = {};
  for (const performer of latest.linked || []) {
    library[String(performer.stashId)] = true;
  }
  const out: HTMLElement[] = [];
  let rank = 0;
  for (const performer of trendingPerf.performers || []) {
    if (library[String(performer.stashId)]) continue;
    rank++;
    if (options.limit != null && out.length >= options.limit) continue;
    if (options.limit != null && rank > options.limit * 3) continue;
    out.push(
      miniPerfCard({
        name: performer.name,
        image: performer.image,
        stashId: performer.stashId,
        // Only the scene count fits: "· recently active" is always ellipsised
        // on a 168px card.
        sub: t("dp.overview.scenes", { n: performer.sceneCount || 0 }),
        badge: t("dp.overview.rank", { rank }),
        badgeKind: "hot",
        badgeTitle: t("dp.overview.rankTitle", { rank }),
        onClick: () =>
          pageActions().openPerfModal({
            src: "hot",
            stashId: performer.stashId,
            name: performer.name,
            image: performer.image,
            sceneCount: performer.sceneCount,
            rank,
          }),
      })
    );
  }
  return out;
}
