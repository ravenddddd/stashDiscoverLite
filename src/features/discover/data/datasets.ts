/**
 * The three datasets the page shows, read from the server store.
 *
 * The catalog and the ranking live on the host, so none of these entry points
 * talks to a source. Each answers from `catalog.scenes` or `catalog.stream`,
 * then runs the same filter pipeline the page always used; the linked-library
 * lookup is still the little Stash session read it was.
 */
import {
  catalogCachedPerformers,
  catalogScenes,
  catalogSearch,
  catalogStream,
  catalogTrendPerformers,
} from "@/api/catalog";
import {
  performerList,
  type PerformerListMode,
  type PerformerListResult,
} from "@/api/performers";
import type { CatalogItem } from "./catalog";
import { catalogRowToScene, catalogSceneItem } from "./catalog";
import { filterPipeline, type PipelineScene } from "./pipeline";
import { prefetchImages } from "@/lib/image-cache";
import { resolveCacheOnly } from "@/config/cache-preference";
import { searchNeedsCache } from "@/config/search";
import { sortNeedsCache } from "@/config/sort";
import { filterFromPage, filterNeedsCache } from "@/ui/scene-filter/host";
import { resolveIncludeUpcoming } from "@/config/released-preference";
import { effectivePerformerFilter } from "@/config/performer-filter";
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
import { LS_PREFIX, MAX_STREAM_PAGE_SIZE, pageState } from "../state";

/** The catalog read caps a page; the newest one is what the page shows. */
export const DISCOVER_FILM_LIMIT = 200;
/** The fallback window for a stream read the caller gave no window for. */
export const TRENDING_LIMIT = 30;
/**
 * Rows the server keeps for the newest list or the ranking:
 * `streams.VIEW_MAX_PAGES` (2) source pages of 100 rows. Past this a view list
 * stops growing; an entity's filmography keeps its own, deeper ceiling.
 */
export const STREAM_MAX_STORED = 200;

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

/** What a stream's pager needs: the reach it shows, and the pages it offers. */
export interface StreamExtent {
  /** What the index and the pager's page count read. */
  total: number;
  /** The pages a jump may open; "next" may walk past them. */
  jumpPages: number;
  /** Rows the stored source pages can answer right now. */
  cached: number;
}

/**
 * Rows a streamed list can answer right now.
 *
 * Newest reads the catalog, so `count` is how many matching rows the store
 * holds — exact, and zero is a list with nothing in it. A wanted or ignored
 * view (`exhaustive`) is answered wholly from the store, so its count is the
 * whole list; otherwise a row past the pages this stream has fetched would
 * have to be walked for. Trending answers from the stored ranking, where
 * `count` is only this page's length: its reach is what the stored source
 * pages hold, capped by the source's own `total` when that is smaller.
 */
export function servableRows(
  result:
    | Pick<
        TrendingResult,
        "count" | "total" | "stored" | "complete" | "exhaustive" | "matched"
      >
    | null
    | undefined,
  stream: "newest" | "trending"
): number {
  const count = toInt(result?.count);
  const stored = toInt(result?.stored);
  const total = toInt(result?.total);
  if (stream === "trending") {
    // The ranking read answers the filtered size itself: a page's length
    // says nothing about a "wanted" view of it.
    if (typeof result?.matched === "number") return toInt(result.matched);
    return stored > 0 ? (total > 0 ? Math.min(stored, total) : stored) : count;
  }
  if (result?.exhaustive === true) return count;
  return stored > 0 ? Math.min(count, stored) : count;
}

/**
 * The two numbers the pager draws.
 *
 * The index shows the list's *reach*, not the rows in hand: the source's own
 * count capped at what the newest list or the ranking will ever store (200),
 * or the exact size
 * once the store holds the list whole. Big numbers the reader can never
 * reach would be worse than the cap, and a list that filtering ends early is
 * only known to be short once a read has proved it (`ceiling`) or the stream
 * turns `complete`.
 *
 * `jumpPages` is how far the pager's jump control may go: the pages the rows
 * in the store already cover. "Next" is not limited by it, so the list grows
 * one page at a time — which is what lets a stream stay honest about what it
 * has confirmed without refusing to move.
 */
export function streamExtent(
  result:
    | (Pick<
        TrendingResult,
        "count" | "total" | "stored" | "complete" | "exhaustive" | "matched"
      > & {
        /** The source's released count, when the read reported one. */
        releasedTotal?: number | null;
      })
    | null
    | undefined,
  stream: "newest" | "trending",
  perPage: number,
  ceiling?: number
): StreamExtent {
  const rows = servableRows(result, stream);
  const whole = result?.complete === true || result?.exhaustive === true;
  const source = toInt(result?.releasedTotal) || toInt(result?.total);
  const cap =
    source > 0 ? Math.min(source, STREAM_MAX_STORED) : STREAM_MAX_STORED;
  const stored = toInt(result?.stored);
  // A ranking keeps the cap's worth of source pages and reports how many rows
  // its filters leave. Once those pages are stored there is nothing left to
  // walk, so that size is the list's whole reach; the cap would offer pages
  // the filters have already emptied (a "121-160 of 200" page holding four).
  const settled =
    stream === "trending" &&
    typeof result?.matched === "number" &&
    stored >= cap;
  // The page on screen must stay drawable even if the counters lag…
  let total = settled ? rows : Math.max(whole ? rows : cap, rows);
  // …but a read that came back empty is the last word on where the list ends.
  if (ceiling && ceiling > 0) total = Math.min(total, ceiling);
  const size = perPage > 0 ? perPage : 1;
  return {
    total,
    jumpPages: Math.max(1, Math.ceil(rows / size)),
    cached: rows,
  };
}

export interface DatasetDeps {
  getStashBoxes(): Promise<BoxLike[]>;
  readPluginSettings(): Promise<Record<string, unknown>>;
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
  /** The lists read the stored rows only (config/cache-preference). */
  cacheOnly: boolean;
  /** The filter dialog's criteria; asking for one forces a stored-row read. */
  criteria: Record<string, unknown> | undefined;
}

/** What a caller may pass to any dataset entry point. */
export interface DatasetOptions {
  force?: boolean;
  /**
   * The page's first paint: answer from the stored rows only (no ownership
   * mirror refresh, no source walk). The normal read follows and replaces it.
   */
  quick?: boolean;
  onProgress?: ((done: number, total: number) => void) | null;
  perPage?: number;
  /** The window a streamed list is read with (see `page-data`). */
  offset?: number;
  limit?: number;
  /** The stored-rows order a local read uses (config/sort). */
  sort?: string;
  direction?: "asc" | "desc";
  /** The shuffle seed, for `random`. */
  seed?: number;
  /** The page layer's free-text search (config/search). */
  q?: string;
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
  linked: LinkedPerformer[];
  latest: unknown[];
  actorsWithNew: unknown[];
}

export interface TrendingResult {
  source: Source;
  fetchedAt?: number;
  fromCache: string;
  items: CatalogItem[];
  /** The window this read answered. */
  offset: number;
  limit: number;
  /** Newest: the matching rows the store holds. Trending: this page's rows. */
  count: number;
  /**
   * Trending only: how many rows of the stored ranking the read's filters
   * (missing, released, decision) leave. `count` is a page's length there, so
   * this is what an exhaustive view's size — and the fetched-rows note —
   * must be read from.
   */
  matched?: number;
  /** The count the source reported, as the stream last saw it. */
  total: number;
  /** Rows the stored source pages hold — the range the pager may jump within. */
  stored: number;
  /** The stored pages cover the source's whole list. */
  complete: boolean;
  /**
   * When the list's head was last confirmed against the source — the server's
   * refresh interval, not the time this read happened (`fetchedAt`).
   */
  confirmedAt: number;
  /**
   * The source's released count, when the read reported one: the honest
   * reach of a "released only" list.
   */
  releasedTotal: number | null;
  /**
   * The refresh interval had run out, so this read answered the head whatever
   * page was asked for. The caller restarts at page 1.
   */
  refreshed: boolean;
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

export interface CachedPerformersView {
  source: Source;
  fromCache: string;
  performers: TrendingPerformersView["performers"];
}

function parseDays(value: unknown, fallback: number): number {
  const parsed =
    typeof value === "number"
      ? value
      : Number.parseInt(String(value ?? ""), 10);
  // There is no "unlimited": the range always truncates, and Sync would walk
  // until the request limit on every pass. Zero and junk take the default.
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

// resolveBase: the source and the window from the plugin settings.
export function resolveBase(): Promise<DiscoverBase> {
  return Promise.all([
    requireDeps().getStashBoxes(),
    requireDeps().readPluginSettings(),
  ]).then((r) => {
    const boxes = (r[0] || []).filter((b) => b?.endpoint);
    const yml = r[1] || {};
    // The list views' own source first (the address), then this tab's pick,
    // then the settings' order.
    const src = resolveSource(
      boxes,
      yml,
      pageState.sourceEndpoint || sessionSource()
    );
    if (!src) throw { sdlKind: "no-box", message: "no stash-box configured" };
    // One window for both jobs: `Sync` crawls it, and the feed shows it. The
    // old page-level lookback was a second number that could disagree with
    // what had actually been fetched.
    const recentDays = parseDays(yml.recentDays, 30);
    const since = requireDeps().recentCutoffDate(recentDays);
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
      // A stored-rows order or search implies the cache (config/sort,
      // config/search): the source only serves its own date feed or ranking,
      // and has no search at all.
      criteria: criteriaFor(pageState.criteria),
      cacheOnly:
        sortNeedsCache(pageState.view, {
          key: pageState.sortKey,
          dir: pageState.sortDir,
        }) ||
        searchNeedsCache(pageState.view, pageState.search) ||
        filterNeedsCache({ criteria: pageState.criteria }) ||
        resolveCacheOnly(yml, currentSearch()),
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
      // v3 carries each performer's subscribed/ignored state; a v2 entry
      // (no `state`) would silently drop every group as unsubscribed.
      const raw = localStorage.getItem(LS_PREFIX + host + ":linked.v3");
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
          LS_PREFIX + host + ":linked.v3",
          JSON.stringify({ fetchedAt: Date.now(), linked })
        );
      } catch {
        /* the memo is an optimisation */
      }
      markLocalMemosFresh();
      return linked;
    });
}

/**
 * The local library read behind a dataset.
 *
 * A quick first paint skips it: the list is about the source's rows, and the
 * badges and co-star groups it would add arrive with the fresh read. Waiting
 * for the whole performer library is what made the "instant" paint slow.
 */
function linkedFor(
  opts: DatasetOptions,
  load: () => Promise<LinkedPerformer[]>
): Promise<LinkedPerformer[]> {
  return opts.quick === true ? Promise.resolve([]) : load();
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
    return linkedFor(opts, () => loadLinked(host, null)).then((linked) =>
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
        q: opts.q || undefined,
        // The dialog's criteria reach this list too: without them the chips
        // and the address say "filtered" while the rows ignore it.
        criteria: base.criteria,
        limit: DISCOVER_FILM_LIMIT,
        quick: opts.quick === true,
      }).then((result) => {
        opts.onProgress?.(1, 1);
        return buildResult(base, linked, result?.scenes ?? []);
      })
    );
  });
}

/**
 * The backend's newest-feed stream id, as `catalog.stream` expects it.
 *
 * It shares the word with nothing else now: the view it feeds is `newest`, and
 * the subscription list is `subscribed`. The wire value stays "latest".
 */
const NEWEST_STREAM = "latest";

/** One source list read on demand, with the library badge attached. */
function getStreamData(
  stream: typeof NEWEST_STREAM | "trend",
  opts: DatasetOptions = {}
): Promise<TrendingResult> {
  opts = opts || {};
  const limit = streamLimit(opts);
  const offset = Math.max(0, toInt(opts.offset));
  return resolveBase().then((base) => {
    const source = base.source;
    return Promise.all([
      linkedFor(opts, () => requireDeps().loadLinked([source.endpoint])),
      catalogStream({
        endpoint: source.endpoint,
        stream,
        offset,
        limit,
        // Every list the page draws is a list of what the library lacks; the
        // server answers from its ownership mirror (owned keys).
        missingOnly: true,
        ...sceneStateQuery(base.sceneState),
        // The released window answers for both lists: a ranking can carry a
        // pre-order, and "hide unreleased" means the same thing there.
        includeUpcoming: base.includeUpcoming,
        cachedOnly: base.cacheOnly,
        // A quick read is answered from stored rows only; the server skips
        // the mirrors and the head walk for it.
        quick: opts.quick === true,
        // A cache-only list reads stored rows in the chosen order. The
        // ranking takes a direction even when it is served from the store
        // without a source walk (`hot` reversed).
        sort: base.cacheOnly || stream === "trend" ? opts.sort : undefined,
        direction:
          base.cacheOnly || stream === "trend" ? opts.direction : undefined,
        seed: base.cacheOnly || stream === "trend" ? opts.seed : undefined,
        q: base.cacheOnly ? opts.q : undefined,
        criteria: base.cacheOnly ? base.criteria : undefined,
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
        offset,
        limit,
        count: toInt(result?.count),
        matched:
          typeof result?.matched === "number"
            ? toInt(result.matched)
            : undefined,
        total: toInt(result?.total),
        stored: toInt(result?.stored),
        complete: result?.complete === true,
        confirmedAt: toInt(result?.fetched_at),
        releasedTotal:
          typeof result?.released_total === "number"
            ? toInt(result.released_total)
            : null,
        refreshed: result?.refreshed === true,
        // A decision view is a view of the plugin's own records; the server
        // does not walk the source for it (see `streams.decision_view`).
        exhaustive: base.cacheOnly || base.sceneState !== "normal",
      };
    });
  });
}

// The trending feed: the stored ranking, missing only, plus the library
// badge. An owned row would take a place the page is for discovering.
export function getTrendingData(
  opts: DatasetOptions = {}
): Promise<TrendingResult> {
  return getStreamData("trend", opts);
}

// The cached mode: the plugin's whole catalog for the selected source, newest
// first. It is not limited to the recent feed's window — "cached" means what
// the store holds. Missing only, like every Discover list; the server pages it.
export function getCachedData(
  opts: DatasetOptions = {}
): Promise<TrendingResult> {
  opts = opts || {};
  const limit = streamLimit(opts);
  const offset = Math.max(0, toInt(opts.offset));
  return resolveBase().then((base) => {
    const source = base.source;
    return Promise.all([
      linkedFor(opts, () => requireDeps().loadLinked([source.endpoint])),
      catalogScenes({
        endpoint: source.endpoint,
        releasedOnly: !base.includeUpcoming,
        missingOnly: true,
        ...sceneStateQuery(base.sceneState),
        q: opts.q || undefined,
        sort: opts.sort || "date",
        direction: opts.direction || "desc",
        seed: opts.seed || undefined,
        criteria: base.criteria,
        offset,
        limit,
        quick: opts.quick === true,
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
      const count = toInt(result?.count);
      return {
        source: source,
        fetchedAt: Date.now(),
        fromCache: "store",
        items: items,
        offset,
        limit,
        count,
        total: count,
        stored: count,
        complete: true,
        confirmedAt: 0,
        releasedTotal: null,
        refreshed: false,
        exhaustive: true,
      };
    });
  });
}

/** What the search mode's one read answers with. */
export interface SourceSearchResult {
  source: Source;
  fetchedAt: number;
  fromCache: string;
  items: CatalogItem[];
  /** The source's total for the term, not the rows this window carries. */
  total: number;
}

// The search mode: the source's own full-text search, one page of it.
//
// It is the only dataset that is not read when the view opens (`viewDataKeys`
// leaves it out); the view reads it when the reader submits a term. The rows
// keep the source's relevance order — sorting is the view's business, over the
// window it already holds.
export function getSourceSearch(
  opts: DatasetOptions = {}
): Promise<SourceSearchResult> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const source = base.source;
    return Promise.all([
      requireDeps().loadLinked([source.endpoint]),
      catalogSearch({
        endpoint: source.endpoint,
        q: String(opts.q ?? ""),
        perPage: 100,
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
        fromCache: "source",
        items: items,
        total: toInt(result?.count),
      };
    });
  });
}

// The newest feed: the source's own newest page (not the subscriptions).
export function getLatestData(
  opts: DatasetOptions = {}
): Promise<TrendingResult> {
  return getStreamData(NEWEST_STREAM, opts);
}

// Discover performers, hot tab: the ranking's performers.
export function getTrendingPerformers(
  opts: DatasetOptions = {}
): Promise<TrendingPerformersView> {
  opts = opts || {};
  return resolveBase().then((base) => {
    return catalogTrendPerformers(
      base.source.endpoint,
      // The gender filter is a page layer now: the read returns every gender
      // and the view narrows it, so switching the filter needs no round trip.
      [],
      // The performers view pages in the browser, so the read asks for the
      // server's whole (clamped) list once and the search narrows it there.
      opts.limit || 200,
      opts.q,
      {
        includeUpcoming: base.includeUpcoming,
        ...sceneStateQuery(base.sceneState),
      }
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

// Discover performers, cached tab: the performers the stored scenes carry.
export function getCachedPerformers(
  opts: DatasetOptions = {}
): Promise<CachedPerformersView> {
  opts = opts || {};
  return resolveBase().then((base) => {
    return catalogCachedPerformers(
      base.source.endpoint,
      opts.q,
      // The view pages in the browser, like the other performer lists.
      2000,
      {
        includeUpcoming: base.includeUpcoming,
        ...sceneStateQuery(base.sceneState),
      }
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
    }));
  });
}

/**
 * The performers page's backend list, one window at a time.
 *
 * The store aggregates the list, applies the scene filters, searches and
 * orders it; the page draws the window. `co` is still the old derived list
 * (it moves with its own semantic change), so this entry point refuses it.
 */
export interface PerformersListData {
  source: Source;
  fromCache: "store";
  fetchedAt: number;
  performers: Array<{
    id: string;
    localId: string;
    name: string;
    image: string | null;
    /** The cached file for a source portrait, when the plugin has it. */
    imageLocal: string;
    favorite: boolean;
    gender: string | null;
    birthDate: string | null;
    country: string | null;
    sceneCount: number;
    imageCount: number;
    newest: string;
    state: "subscribed" | "ignored" | null;
    inLibrary: boolean;
    /** `hot`: the performer's place in the stored ranking. */
    rank: number | null;
    /** `co`: who this performer co-stars with, by shared scene count. */
    coWith: Array<{ id: string; name: string; count: number }>;
  }>;
  total: number;
  offset: number;
  limit: number;
}

/** The library switch as the page resolves it, for the co aggregation. */
function includeLibraryOf(base: DiscoverBase): boolean {
  return effectivePerformerFilter(
    {
      gender: pageState.perfGender,
      trans: pageState.perfTrans,
      lib: pageState.perfLib,
    },
    base.yml
  ).lib;
}

function performersResult(
  base: DiscoverBase,
  result: {
    performers?: PerformerListResult["performers"];
    total?: number;
    offset?: number;
    limit?: number;
  }
): PerformersListData {
  return {
    source: base.source,
    fromCache: "store",
    fetchedAt: Date.now(),
    performers: (result.performers || []).map((row) => ({
      id: row.id,
      localId: row.local_id,
      name: row.name,
      image: row.image,
      imageLocal: row.image_local || "",
      favorite: row.favorite === true,
      gender: row.gender,
      birthDate: row.birth_date,
      country: row.country,
      sceneCount: toInt(row.scene_count),
      imageCount: toInt(row.image_count),
      newest: row.newest || "",
      state:
        row.state === "subscribed" || row.state === "ignored"
          ? row.state
          : null,
      inLibrary: row.in_library === true,
      rank: typeof row.rank === "number" && row.rank > 0 ? row.rank : null,
      coWith: Array.isArray(row.co_with)
        ? row.co_with.map((entry) => ({
            id: String(entry.id || ""),
            name: String(entry.name || ""),
            count: toInt(entry.count),
          }))
        : [],
    })),
    total: toInt(result.total),
    offset: toInt(result.offset),
    limit: toInt(result.limit),
  };
}

/**
 * One backend page of the performers list the view is on.
 *
 * `local` is aggregated by the store over the subscription window; `co` over
 * the cached scenes; the other two still derive their cards in the browser
 * and page locally, so this entry point is only called for the first two.
 */
export function getPerformersData(
  opts: DatasetOptions = {}
): Promise<PerformersListData> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const mode = pageState.perfSource;
    const offset = Math.max(0, toInt(opts.offset));
    const limit = Math.max(1, toInt(opts.limit) || DISCOVER_FILM_LIMIT);
    return performerList({
      endpoint: base.source.endpoint,
      mode,
      offset,
      limit,
      sort: pageState.perfSort,
      direction: pageState.perfSortDir === "desc" ? "desc" : "asc",
      q: opts.q || undefined,
      includeUpcoming: base.includeUpcoming,
      sceneState: base.sceneState,
      includeLibrary: mode === "local" ? undefined : includeLibraryOf(base),
    }).then((result) => performersResult(base, result));
  });
}

const CO_STARS_MODE: PerformerListMode = "co";
const HOT_STARS_MODE: PerformerListMode = "hot";

/** A small ranking window for the overview's module. */
export function getHotStarsData(
  opts: DatasetOptions = {}
): Promise<PerformersListData> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const limit = Math.max(1, toInt(opts.limit) || 60);
    return performerList({
      endpoint: base.source.endpoint,
      mode: HOT_STARS_MODE,
      offset: 0,
      limit,
      q: opts.q || undefined,
      includeUpcoming: base.includeUpcoming,
      sceneState: base.sceneState,
      includeLibrary: includeLibraryOf(base),
    }).then((result) => performersResult(base, result));
  });
}

/** A small co-star window for the overview's module. */
export function getCoStarsData(
  opts: DatasetOptions = {}
): Promise<PerformersListData> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const limit = Math.max(1, toInt(opts.limit) || 60);
    return performerList({
      endpoint: base.source.endpoint,
      mode: CO_STARS_MODE,
      offset: 0,
      limit,
      q: opts.q || undefined,
      includeUpcoming: base.includeUpcoming,
      sceneState: base.sceneState,
      includeLibrary: includeLibraryOf(base),
    }).then((result) => performersResult(base, result));
  });
}

/** The page's criteria as the backend reads them, or undefined when none. */
function criteriaFor(
  encoded: readonly string[]
): Record<string, unknown> | undefined {
  const filter = filterFromPage({ criteria: encoded });
  return filter.criteria.length ? filter.makeFilter() : undefined;
}
