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
import { resolveIncludeUpcoming } from "@/config/released-preference";
import {
  effectiveSceneState,
  type SceneStateFilter,
  sceneStateFromSearch,
  sceneStateQuery,
} from "@/config/scene-state";
import { sessionSource } from "@/config/session-source";
import {
  type BoxLike,
  boxesOf,
  type LinkedPerformer,
  localMemosDirty,
  markLocalMemosFresh,
  resolveSource,
  type Source,
} from "./source";
import { LS_PREFIX, MAX_STREAM_PAGE_SIZE } from "../state";

/** The catalog read caps a page; the newest one is what the page shows. */
export const DISCOVER_FILM_LIMIT = 200;
/** The fallback window for a stream read the caller gave no window for. */
export const TRENDING_LIMIT = 30;
/**
 * Rows the server keeps for one stream: `streams.MAX_PAGES` (20) source pages
 * of `queries.PER_PAGE` (100) rows. Past this a stream stops growing.
 */
export const STREAM_MAX_STORED = 2000;

function toInt(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

/** The window one stream read asks for: the caller's, or the fallback one. */
function streamLimit(opts: DatasetOptions): number {
  const asked = opts.limit ?? opts.perPage ?? TRENDING_LIMIT;
  const integer = Number.isFinite(asked) ? Math.floor(asked) : 0;
  return Math.min(Math.max(integer, 1), MAX_STREAM_PAGE_SIZE);
}

/**
 * Rows a streamed list can page through.
 *
 * Newest answers a slice of the stored catalog, so `count` is how many
 * matching rows the store holds. Trending answers from the stored ranking,
 * where `count` is only this page's length: its range is what the stored
 * source pages hold (`stored`), capped by the source's own `total` when that
 * is smaller.
 *
 * A read fills exactly the window it was asked for, so those numbers would
 * leave the pager on the page it just drew. While the source has not been
 * walked to its end (`complete`), the store still has room for another page,
 * and the list is not one the store already holds whole (`exhaustive` — a
 * wanted/ignored view never walks the source), one more page is on offer: the
 * next turn is what finds out whether it holds anything.
 */
export function streamRowCount(
  result:
    | Pick<
        TrendingResult,
        "count" | "total" | "stored" | "items" | "complete" | "exhaustive"
      >
    | null
    | undefined,
  stream: "newest" | "trending",
  perPage: number
): number {
  const shown = Array.isArray(result?.items) ? result.items.length : 0;
  const count = toInt(result?.count);
  const stored = toInt(result?.stored);
  const total = toInt(result?.total);
  // Newest's count is the number of matching rows the store holds, exact —
  // including zero, which is a list with nothing in it rather than a reason
  // to fall back on how many rows happen to be stored.
  const known =
    stream === "newest"
      ? count
      : stored > 0
        ? total > 0
          ? Math.min(stored, total)
          : stored
        : count;
  const exhausted =
    result?.complete === true ||
    result?.exhaustive === true ||
    stored >= STREAM_MAX_STORED ||
    perPage <= 0 ||
    known <= 0;
  return Math.max(known + (exhausted ? 0 : perPage), shown);
}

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
  /** The settings switch "include unreleased"; off shows released only. */
  includeUpcoming: boolean;
  /** The tri-state scene filter: normal, wanted or ignored. */
  sceneState: SceneStateFilter;
}

/** What a caller may pass to any dataset entry point. */
export interface DatasetOptions {
  force?: boolean;
  noStale?: boolean;
  onProgress?: ((done: number, total: number) => void) | null;
  perPage?: number;
  /** The window a streamed list is read with (see `page-data`). */
  offset?: number;
  limit?: number;
}

/** The shapes the three entry points answer with. */
export interface DiscoverResult {
  source: Source;
  boxes: BoxLike[];
  /** The stored `sources` setting, as the picker reads it. */
  sources?: unknown;
  since: string | null;
  recentDays: number;
  includeUpcoming: boolean;
  fetchedAt?: number;
  fromCache: string;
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
  /** The window this read answered. */
  offset: number;
  limit: number;
  /** Newest: the matching rows the store holds. Trending: this page's rows. */
  count: number;
  /** The count the source reported, as the stream last saw it. */
  total: number;
  /** Rows the stored source pages hold — the range the pager may jump within. */
  stored: number;
  /** The stored pages cover the source's whole list. */
  complete: boolean;
  /**
   * The store holds this list whole, so a page turn cannot fetch more.
   *
   * A wanted or ignored view reads the plugin's own decisions: the server
   * never walks the source to fill one (there would be nothing to find), so
   * the rows in the store are the whole answer and `count` is exact.
   */
  exhaustive: boolean;
}

export interface TrendingPerformersView {
  source: Source;
  fromCache: string;
  performers: Array<{
    stashId: string;
    name?: string;
    gender: string | null;
    birthDate: string | null;
    country: string | null;
    sceneCount: number;
    image: string | null;
    /** The cached file for `image`, once the plugin has downloaded it. */
    imageLocal: string | null;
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
    const src = resolveSource(boxes, yml, sessionSource());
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
      // The address, this tab's pick, then the setting: the same answer the
      // toolbar's button draws (config/released-preference).
      includeUpcoming: resolveIncludeUpcoming(yml, currentSearch()),
      sceneState: effectiveSceneState(
        sceneStateFromSearch(currentSearch()),
        yml
      ),
    };
  });
}

/** The address's search string, or "" outside a browser. */
function currentSearch(): string {
  try {
    return typeof window === "undefined"
      ? ""
      : String(window.location.search || "");
  } catch {
    return "";
  }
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
    includeUpcoming: base.includeUpcoming,
  });
  return {
    source: base.source,
    boxes: base.boxes,
    sources: base.yml.sources,
    since: base.since,
    recentDays: base.recentDays,
    includeUpcoming: base.includeUpcoming,
    fetchedAt: Date.now(),
    fromCache: "store",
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
        // The subscription scope is resolved by the server (Stash's custom
        // field); the page never supplies the ids.
        subscribedOnly: true,
        since: base.since ?? undefined,
        // "Released only" is a setting: a page ordered newest-first is
        // pre-orders on a source that lists them, and the feed would come
        // back empty.
        releasedOnly: !base.includeUpcoming,
        missingOnly: true,
        ...sceneStateQuery(base.sceneState),
        limit: DISCOVER_FILM_LIMIT,
      }).then((result) => {
        opts.onProgress?.(1, 1);
        return buildResult(base, linked, result?.scenes ?? []);
      })
    );
  });
}

/** One source list read on demand, with the library badge attached. */
function getStreamData(
  stream: "trend" | "latest",
  opts: DatasetOptions = {},
  extra: { upcomingFromSetting?: boolean } = {}
): Promise<TrendingResult> {
  opts = opts || {};
  const limit = streamLimit(opts);
  const offset = Math.max(0, toInt(opts.offset));
  return resolveBase().then((base) => {
    const source = base.source;
    return Promise.all([
      requireDeps().loadLinked([source.endpoint]),
      catalogStream({
        endpoint: source.endpoint,
        stream,
        offset,
        limit,
        // Every list the page draws is a list of what the library lacks; the
        // server answers from its ownership mirror (owned keys).
        missingOnly: true,
        ...sceneStateQuery(base.sceneState),
        includeUpcoming:
          extra.upcomingFromSetting === true && base.includeUpcoming,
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
        offset,
        limit,
        count: toInt(result?.count),
        total: toInt(result?.total),
        stored: toInt(result?.stored),
        complete: result?.complete === true,
        // A decision view is a view of the plugin's own records; the server
        // does not walk the source for it (see `streams.decision_view`).
        exhaustive: base.sceneState !== "normal",
      };
    });
  });
}

// The trending drill: the stored ranking, missing only, plus the library
// badge. An owned row would take a place the page is for discovering.
export function getTrendingData(
  opts: DatasetOptions = {}
): Promise<TrendingResult> {
  return getStreamData("trend", opts);
}

// The newest drill: the source's own newest page (not the subscriptions).
export function getLatestData(
  opts: DatasetOptions = {}
): Promise<TrendingResult> {
  return getStreamData("latest", opts, { upcomingFromSetting: true });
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
      opts.perPage || 40
    ).then((performers) => ({
      source: base.source,
      fromCache: "store",
      performers: performers.map((performer) => ({
        stashId: performer.id,
        name: performer.name,
        gender: performer.gender || null,
        birthDate: performer.birth_date || null,
        country: performer.country || null,
        sceneCount: performer.scene_count || 0,
        image: performer.image || null,
        imageLocal: performer.image_local || null,
      })),
      degraded: false,
    }));
  });
}
