/**
 * The three datasets the page shows, read from the server store.
 *
 * The sync keeps the catalog and the ranking snapshots on the host, so none of
 * these entry points talks to a source. Each answers from `catalog.films` or
 * `ranks.*` and then runs the same filter pipeline the page always used; the
 * library lookups (linked performers, owned keys) are still the little Stash
 * session reads they were.
 */
import { catalogFilms, ranksFilms, ranksPerformers } from "@/api/catalog";
import { localDateStr } from "@/lib/dates";
import { dpPrefs, dpRecentDays } from "../state";
import type { CatalogItem } from "./catalog";
import {
  catalogFilmItem,
  catalogRowToScene,
  catalogSceneItem,
} from "./catalog";
import { filterPipeline, type PipelineScene } from "./pipeline";
import {
  type BoxLike,
  boxesOf,
  type LinkedPerformer,
  localMemosDirty,
  markLocalMemosFresh,
  resolveSource,
  type Source,
} from "./source";
import { LS_PREFIX } from "../state";

/** The server caps a film page at 200; the newest page is what the page shows. */
export const DISCOVER_FILM_LIMIT = 200;
/** The source's trending page is one page of thirty. */
export const TRENDING_LIMIT = 30;

export interface DatasetDeps {
  getStashBoxes(): Promise<BoxLike[]>;
  getPluginSettings(): Promise<Record<string, unknown>>;
  recentCutoffDate(days: number): string | null;
  ignore(): {
    scenes(): Record<string, unknown>;
    performers(): Record<string, unknown>;
  } | null;
  loadLinked(endpoints: readonly string[] | null): Promise<LinkedPerformer[]>;
  loadOwned(): Promise<Record<string, true>>;
}

let deps: DatasetDeps | null = null;

export function configureDatasets(next: DatasetDeps | null): void {
  deps = next;
}

function requireDeps(): DatasetDeps {
  if (!deps) throw new Error("datasets are not configured");
  return deps;
}

/** The resolved source and the windows every dataset is fetched with. */
interface DiscoverBase {
  boxes: BoxLike[];
  yml: Record<string, unknown>;
  source: Source;
  since: string | null;
  recentDays: number;
}

/** What a caller may pass to any dataset entry point. */
export interface DatasetOptions {
  force?: boolean;
  noStale?: boolean;
  onProgress?: ((done: number, total: number) => void) | null;
  perPage?: number;
}

/** The local library snapshot, kept apart from the store reads. */
interface LocalSnapshot {
  linked: LinkedPerformer[];
  ownedKeys: Record<string, true>;
}

/** The shapes the three entry points answer with. */
export interface DiscoverResult {
  source: Source;
  boxes: BoxLike[];
  since: string | null;
  recentDays: number;
  fetchedAt?: number;
  fromCache: string;
  linkedCount: number;
  cacheTrim: { kept: number; seen: number } | null;
  linked: LinkedPerformer[];
  latest: unknown[];
  actorsWithNew: unknown[];
  /** The feed reads every configured source, not just `source`. */
  mixed?: boolean;
}

export interface TrendingResult {
  source: Source;
  fetchedAt?: number;
  fromCache: string;
  items: CatalogItem[];
  cacheTrim: { kept: number; seen: number } | null;
}

export interface TrendingPerformersView {
  source: Source;
  fromCache: string;
  performers: Array<{
    stashId: string;
    name?: string;
    gender: string | null;
    birthDate: string | null;
    sceneCount: number;
    image: string | null;
  }>;
  degraded?: boolean;
}

// The aggregation entry points (P3/P4); also exposed on `SDR.dp` for the
// console. resolveBase: the source and the two windows from the settings.
export function resolveBase(): Promise<DiscoverBase> {
  return Promise.all([
    requireDeps().getStashBoxes(),
    requireDeps().getPluginSettings(),
  ]).then((r) => {
    const boxes = (r[0] || []).filter((b) => b?.endpoint);
    const yml = r[1] || {};
    const src = resolveSource(boxes, yml);
    if (!src) throw { sdrKind: "no-box", message: "no stash-box configured" };
    const recentDays = dpRecentDays();
    const since =
      recentDays > 0 ? requireDeps().recentCutoffDate(recentDays) : null;
    return {
      boxes: boxes,
      yml: yml,
      source: src,
      since: since,
      recentDays: recentDays,
    };
  });
}

// linked + ownedKeys get their own key and no rotation: the reads are local
// and cheap, and the page's scene data no longer touches this snapshot.
// Read path: the local cache, then the session memo, then the library query.
function cacheWriteLinkedOwned(
  host: string,
  linked: LinkedPerformer[],
  ownedKeys: Record<string, true>
): void {
  try {
    localStorage.setItem(
      LS_PREFIX + host + ":local.v1",
      JSON.stringify({
        fetchedAt: Date.now(),
        linked: linked,
        ownedKeys: ownedKeys,
      })
    );
  } catch (_) {}
}

function loadLinkedOwned(
  host: string,
  endpoints: readonly string[] | null
): Promise<LocalSnapshot> {
  if (!localMemosDirty()) {
    try {
      const raw = localStorage.getItem(LS_PREFIX + host + ":local.v1");
      if (raw) {
        const e = JSON.parse(raw) as {
          fetchedAt?: number;
          linked?: LinkedPerformer[];
          ownedKeys?: Record<string, true>;
        } | null;
        // A ten-minute TTL: this snapshot used to have none, and an import
        // only changed the library, so a scene already owned stayed in Latest
        // until the whole cache expired. The local queries are cheap enough to
        // recompute.
        const fresh = e && Date.now() - (e.fetchedAt || 0) < 10 * 60 * 1000;
        if (
          e &&
          fresh &&
          Array.isArray(e.linked) &&
          e.ownedKeys &&
          typeof e.ownedKeys === "object"
        ) {
          return Promise.resolve({ linked: e.linked, ownedKeys: e.ownedKeys });
        }
      }
    } catch (_) {}
  }
  return Promise.all([
    requireDeps().loadLinked(endpoints),
    requireDeps().loadOwned(),
  ]).then((r) => {
    cacheWriteLinkedOwned(host, r[0], r[1]);
    markLocalMemosFresh();
    return { linked: r[0], ownedKeys: r[1] };
  });
}

function buildResult(
  base: DiscoverBase,
  linked: LinkedPerformer[],
  ownedKeys: Record<string, true>,
  films: Parameters<typeof catalogFilmItem>[1][]
): DiscoverResult {
  const scenes: PipelineScene[] = films.map((film) => ({
    scene: catalogRowToScene(film.scene),
    // The card's own row names the source: a film can be carried by several,
    // and the item's box, its ignore key and its deep link are per source.
    endpoint: String(
      film.sources?.[0]?.endpoint ?? base.source.endpoint
    ).toLowerCase(),
  }));
  const filtered = filterPipeline({
    scenes: scenes,
    boxes: boxesOf(base.boxes),
    ownedKeys: ownedKeys,
    linked: linked,
    ignore: requireDeps().ignore(),
  });
  return {
    source: base.source,
    boxes: base.boxes,
    since: base.since,
    recentDays: base.recentDays,
    fetchedAt: Date.now(),
    fromCache: "store",
    mixed: true,
    linkedCount: linked.length,
    cacheTrim: null,
    // `linked` travels with the result: the co-star derivation and the
    // view's avatars and the cards' local performer mapping all need it.
    linked: linked,
    latest: filtered.latest,
    actorsWithNew: filtered.actorsWithNew,
  };
}

// The performer side: the local library snapshot plus this window's catalog
// films.
export function getDiscoverData(
  opts: DatasetOptions = {}
): Promise<DiscoverResult> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const host = base.source.host;
    return loadLinkedOwned(host, null).then((lo) =>
      catalogFilms({
        since: base.since ?? undefined,
        // Released only: a page ordered newest-first is pre-orders on a source
        // that lists them, and the feed would come back empty.
        until: localDateStr(new Date()),
        // The feed is what the subscriptions fetched. Trending's rows are in
        // the same table for the ranking to join, and are not part of it.
        excludeOrigin: "trending",
        limit: DISCOVER_FILM_LIMIT,
      }).then((result) => {
        opts.onProgress?.(1, 1);
        return buildResult(base, lo.linked, lo.ownedKeys, result?.films ?? []);
      })
    );
  });
}

// The trending drill: the store's ranking snapshot, plus the library badge.
export function getTrendingData(
  opts: DatasetOptions = {}
): Promise<TrendingResult> {
  opts = opts || {};
  const limit =
    opts.perPage && opts.perPage > TRENDING_LIMIT
      ? opts.perPage
      : TRENDING_LIMIT;
  return resolveBase().then((base) => {
    const source = base.source;
    return Promise.all([
      requireDeps().loadLinked([source.endpoint]),
      ranksFilms(source.endpoint, "trending", limit),
    ]).then(([linked, result]) => {
      const library: Record<string, true> = {};
      for (const performer of linked) library[performer.stashId] = true;
      const items = (result?.films ?? []).map(({ scene }) => {
        const item = catalogSceneItem(source, scene);
        const performers =
          (
            item.scene as {
              performers?: Array<{ performer?: { id?: string } }>;
            }
          ).performers ?? [];
        item.hasLocalPerformer = performers.some((entry) => {
          const id = entry.performer?.id;
          return !!id && !!library[id];
        });
        return item;
      });
      return {
        source: source,
        fetchedAt: Date.now(),
        fromCache: "store",
        items: items,
        cacheTrim: null,
      };
    });
  });
}

// Discover performers, hot tab: the snapshot's performers. The co-star source
// is derived from the latest data instead.
export function getTrendingPerformers(
  opts: DatasetOptions = {}
): Promise<TrendingPerformersView> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const prefs = dpPrefs();
    const genders =
      Array.isArray(prefs.genderFilter) && prefs.genderFilter.length
        ? (prefs.genderFilter as string[])
        : ["FEMALE", "TRANSGENDER_FEMALE"];
    return ranksPerformers(
      base.source.endpoint,
      "trending",
      genders,
      opts.perPage || 24
    ).then((result) => ({
      source: base.source,
      fromCache: "store",
      performers: (result?.performers ?? []).map((performer) => ({
        stashId: performer.id,
        name: performer.name,
        gender: performer.gender || null,
        birthDate: performer.birth_date || null,
        sceneCount: performer.scene_count || 0,
        image: performer.image || null,
      })),
      degraded: false,
    }));
  });
}
