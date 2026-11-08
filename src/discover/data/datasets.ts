/**
 * The three datasets the page shows, read from the server store.
 *
 * The catalog and the ranking live on the host, so none of these entry points
 * talks to a source. Each answers from `catalog.scenes` or `catalog.stream`,
 * then runs the same filter pipeline the page always used; the linked-library
 * lookup is still the little Stash session read it was.
 */
import {
  catalogScenes,
  catalogStream,
  catalogTrendPerformers,
} from "@/api/catalog";
import type { CatalogItem } from "./catalog";
import { catalogRowToScene, catalogSceneItem } from "./catalog";
import { filterPipeline, type PipelineScene } from "./pipeline";
import { prefetchImages } from "@/lib/image-cache";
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

/** The catalog read caps a page; the newest one is what the page shows. */
export const DISCOVER_FILM_LIMIT = 200;
/** The source's trending list is one page of thirty. */
export const TRENDING_LIMIT = 30;

export interface DatasetDeps {
  getStashBoxes(): Promise<BoxLike[]>;
  getPluginSettings(): Promise<Record<string, unknown>>;
  recentCutoffDate(days: number): string | null;
  loadLinked(endpoints: readonly string[] | null): Promise<LinkedPerformer[]>;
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

function parseDays(value: unknown, fallback: number): number {
  const parsed =
    typeof value === "number"
      ? value
      : Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

// resolveBase: the source and the window from the plugin settings.
export function resolveBase(): Promise<DiscoverBase> {
  return Promise.all([
    requireDeps().getStashBoxes(),
    requireDeps().getPluginSettings(),
  ]).then((r) => {
    const boxes = (r[0] || []).filter((b) => b?.endpoint);
    const yml = r[1] || {};
    const src = resolveSource(boxes, yml);
    if (!src) throw { sdrKind: "no-box", message: "no stash-box configured" };
    // One window for both jobs: `Sync` crawls it, and the feed shows it. The
    // old page-level lookback was a second number that could disagree with
    // what had actually been fetched.
    const recentDays = parseDays(yml.recentDays, 30);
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

/** The linked-library snapshot, cached for ten minutes. */
function loadLinked(host: string, endpoints: readonly string[] | null) {
  if (!localMemosDirty()) {
    try {
      const raw = localStorage.getItem(LS_PREFIX + host + ":linked.v2");
      if (raw) {
        const entry = JSON.parse(raw) as {
          fetchedAt?: number;
          linked?: LinkedPerformer[];
        } | null;
        const fresh =
          entry && Date.now() - (entry.fetchedAt || 0) < 10 * 60 * 1000;
        if (entry && fresh && Array.isArray(entry.linked)) {
          return Promise.resolve(entry.linked);
        }
      }
    } catch {
      /* a blocked store only means one query */
    }
  }
  return requireDeps()
    .loadLinked(endpoints)
    .then((linked) => {
      try {
        localStorage.setItem(
          LS_PREFIX + host + ":linked.v2",
          JSON.stringify({ fetchedAt: Date.now(), linked })
        );
      } catch {
        /* the memo is an optimisation */
      }
      markLocalMemosFresh();
      return linked;
    });
}

function buildResult(
  base: DiscoverBase,
  linked: LinkedPerformer[],
  rows: Parameters<typeof catalogRowToScene>[0][]
): DiscoverResult {
  // The cards are about to be drawn: have the server cache their covers.
  prefetchImages(rows.map((row) => row.images?.[0]));
  const scenes: PipelineScene[] = rows.map((row) => ({
    scene: catalogRowToScene(row),
    endpoint: String(row.endpoint ?? base.source.endpoint).toLowerCase(),
  }));
  const filtered = filterPipeline({
    scenes: scenes,
    boxes: boxesOf(base.boxes),
    linked: linked,
  });
  return {
    source: base.source,
    boxes: base.boxes,
    since: base.since,
    recentDays: base.recentDays,
    fetchedAt: Date.now(),
    fromCache: "store",
    linkedCount: linked.length,
    cacheTrim: null,
    // `linked` travels with the result: the co-star derivation and the
    // view's avatars and the cards' local performer mapping all need it.
    linked: linked,
    latest: filtered.latest,
    actorsWithNew: filtered.actorsWithNew,
  };
}

// The performer side: the local library snapshot plus this window's feed.
export function getDiscoverData(
  opts: DatasetOptions = {}
): Promise<DiscoverResult> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const host = base.source.host;
    return loadLinked(host, null).then((linked) =>
      catalogScenes({
        endpoint: base.source.endpoint,
        feedOnly: true,
        since: base.since ?? undefined,
        // Released only: a page ordered newest-first is pre-orders on a source
        // that lists them, and the feed would come back empty.
        releasedOnly: true,
        missingOnly: true,
        limit: DISCOVER_FILM_LIMIT,
      }).then((result) => {
        opts.onProgress?.(1, 1);
        return buildResult(base, linked, result?.scenes ?? []);
      })
    );
  });
}

// The trending drill: the stored ranking, plus the library badge.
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
      catalogStream({
        endpoint: source.endpoint,
        stream: "trend",
        limit,
      }),
    ]).then(([linked, result]) => {
      const library: Record<string, true> = {};
      for (const performer of linked) library[performer.stashId] = true;
      const items = (result?.scenes ?? []).map((row) => {
        const item = catalogSceneItem(source, row);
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

// Discover performers, hot tab: the ranking's performers.
export function getTrendingPerformers(
  opts: DatasetOptions = {}
): Promise<TrendingPerformersView> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const genders = ["FEMALE", "TRANSGENDER_FEMALE"];
    return catalogTrendPerformers(
      base.source.endpoint,
      genders,
      opts.perPage || 24
    ).then((performers) => ({
      source: base.source,
      fromCache: "store",
      performers: performers.map((performer) => ({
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
