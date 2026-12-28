/**
 * The Discover film lists: the subscription feed, the source's newest and
 * ranking, the stored catalog and the source search.
 *
 * Every entry point answers from `catalog.scenes` or `catalog.stream`; none
 * talks to a source directly. The rows become the page's cards here, and the
 * pager numbers come from the read's window (`streamExtent`).
 */
import {
  catalogScenes,
  catalogSearch,
  catalogStream,
  type CatalogWindow,
} from "@/api/catalog";
import { searchByOf, type SearchBy } from "@/config/search";
import { hostWithPort } from "@/lib/box-url";
import { prefetchImages } from "@/lib/image-cache";
import { imageRef } from "@/data/image-ref";
import { pagerFromWindow } from "@/data/window-pager";
import { sceneImages } from "@/data/catalog-rows";
import { libraryFlags } from "@/data/library-flags";
import type { CatalogItem } from "@/features/core/data/catalog";
import {
  catalogRowToScene,
  catalogSceneItem,
} from "@/features/core/data/catalog";
import { boxesOf, shapeBoxItem } from "@/features/core/data/box";
import type { StashBox } from "@/data/source-rows";
import {
  requireDeps,
  resolveBase,
  streamLimit,
  toInt,
  type DatasetOptions,
  type DiscoverBase,
} from "@/features/core/data/base";
import { type LinkedPerformer, type Source } from "@/features/core/data/source";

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
 * The two numbers the pager draws.
 *
 * The read answered them in its window: the reach, the rows its filters
 * leave now, and whether the reach is the true end. The surface only applies
 * the boundary a past-the-end read taught the page — a page the store turned
 * out not to have must not be offered again.
 *
 * `jumpPages` is how far the pager's jump control may go: the pages the rows
 * in the store already cover. "Next" is not limited by it, so the list grows
 * one page at a time — which is what lets a stream stay honest about what it
 * has confirmed without refusing to move.
 */
export function streamExtent(
  result: Pick<TrendingResult, "window"> | null | undefined,
  perPage: number,
  ceiling?: number
): StreamExtent {
  const win = result?.window;
  const pager = pagerFromWindow(win, perPage, ceiling);
  return {
    total: pager.total,
    jumpPages: pager.jumpPages,
    cached: Math.max(0, Math.trunc(win?.matched ?? 0)),
  };
}

/**
 * Gives each card the "a linked performer is in this scene" mark.
 *
 * The library's performer links arrive once per read; the cards' badges read
 * the mark. Shared by the stream, cached and search reads.
 */
function markLocalPerformers(
  items: CatalogItem[],
  linked: LinkedPerformer[]
): CatalogItem[] {
  const library: Record<string, true> = {};
  for (const performer of linked) library[performer.stashId] = true;
  for (const item of items) {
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
  }
  return items;
}

/** A store read's window: the read answered the whole filtered list. */
function storeWindow(count: number): CatalogWindow {
  return { matched: count, reach: count, whole: true, ended: false };
}

/** The shapes the film entry points answer with. */
export interface DiscoverResult {
  source: Source;
  boxes: StashBox[];
  since: string | null;
  includeUpcoming: boolean;
  /** The page's cards. */
  items: unknown[];
  /**
   * The window this read answered, and the filtered rows it is a page of.
   *
   * The subscription feed is read one page at a time from the store, so the
   * pager's reach and the number beside it come from the server's count —
   * not from the rows this one page happens to carry.
   */
  offset?: number;
  limit?: number;
  count?: number;
  total?: number;
  stored?: number;
  complete?: boolean;
  exhaustive?: boolean;
}

export interface TrendingResult {
  source: Source;
  items: CatalogItem[];
  /** The read's pager window; the single source for the numbers below it. */
  window?: CatalogWindow;
  /** The window this read answered. */
  offset: number;
  limit: number;
  /** The rows this page's filters matched in the store. */
  count: number;
  /**
   * When the list's head was last confirmed against the source — the server's
   * refresh interval, not the time this read happened.
   */
  confirmedAt: number;
  /**
   * The refresh interval had run out, so this read answered the head whatever
   * page was asked for. The caller restarts at page 1.
   */
  refreshed: boolean;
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
  rows: Parameters<typeof catalogRowToScene>[0][]
): DiscoverResult {
  const known = new Map(
    boxesOf(base.boxes).map((box) => [String(box.endpoint).toLowerCase(), box])
  );
  const items = rows.map((row) => {
    const scene = catalogRowToScene(row);
    const endpoint = String(row.endpoint ?? base.source.endpoint).toLowerCase();
    const box = known.get(endpoint) ?? {
      endpoint: endpoint,
      host: hostWithPort(endpoint),
    };
    // The decision state (an owned row reads as "open the local scene" in
    // the dialog) and the decision key ride with the item, as they do in the
    // other list conversions.
    const item = shapeBoxItem(box, scene) as CatalogItem;
    if (row.state) item.state = row.state;
    if (row.key) item.key = row.key;
    return item;
  });
  // The cards are about to be drawn: have the server cache their covers. The
  // conversion above seeded the local-image map, so covers that are already
  // on disk are not queued for an op that would only confirm them, and an
  // owned row's library screenshot is local and not queued at all.
  prefetchImages(
    rows.map((row) =>
      imageRef("cover", row.endpoint, row.id, sceneImages(row)[0]?.url)
    )
  );
  return {
    source: base.source,
    boxes: base.boxes,
    since: base.since,
    includeUpcoming: base.includeUpcoming,
    items: items,
  };
}

// The performer side: the local library snapshot plus this window's feed.
export function getDiscoverData(
  opts: DatasetOptions = {}
): Promise<DiscoverResult> {
  const offset = Math.max(0, toInt(opts.offset));
  const limit = streamLimit(opts);
  return resolveBase().then((base) =>
    catalogScenes({
      endpoint: base.source.endpoint,
      // The subscription scope is resolved by the server (Stash's custom
      // field); the page never supplies the ids.
      subscribedOnly: true,
      since: base.since ?? undefined,
      ...libraryFlags(base.includeOwned),
      q: opts.q || undefined,
      // The list's criteria carry the window, the state and the cache
      // scope; the dialog's own criteria ride along.
      criteria: base.criteria,
      // The store sorts and counts, so a page is a slice of the whole
      // filtered list: the pager's reach and the number beside it are the
      // server's answer, not this page's length.
      sort: opts.sort || "date",
      direction: opts.direction || "desc",
      seed: opts.seed || undefined,
      offset,
      limit,
      quick: opts.quick === true,
    }).then((result) => {
      const count = toInt(result?.count);
      const built = buildResult(base, result?.scenes ?? []);
      return {
        ...built,
        offset,
        limit,
        count,
        total: count,
        stored: count,
        // A store read answers the whole filtered list; nothing is walked.
        complete: true,
        exhaustive: true,
        window: storeWindow(count),
      };
    })
  );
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
        // The default list is what the library lacks; including owned rows
        // turns the mirror's other half on.
        ...libraryFlags(base.includeOwned),
        criteria: base.criteria,
        // A quick read is answered from stored rows only; the server skips
        // the mirrors and the head walk for it.
        quick: opts.quick === true,
        // The manual refresh: the stream's stored pages and clock clear, and
        // the walk starts at the head again.
        reset: opts.reset === true,
        // A cache-only list reads stored rows in the chosen order. The
        // ranking takes a direction even when it is served from the store
        // without a source walk (`hot` reversed).
        sort: base.cacheOnly || stream === "trend" ? opts.sort : undefined,
        direction:
          base.cacheOnly || stream === "trend" ? opts.direction : undefined,
        seed: base.cacheOnly || stream === "trend" ? opts.seed : undefined,
        q: base.cacheOnly ? opts.q : undefined,
      }),
    ]).then(([linked, result]) => {
      const items = markLocalPerformers(
        (result?.scenes ?? []).map((row) => catalogSceneItem(source, row)),
        linked
      );
      return {
        source: source,
        items: items,
        window: result?.window,
        offset,
        limit,
        count: toInt(result?.count),
        confirmedAt: toInt(result?.fetched_at),
        refreshed: result?.refreshed === true,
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
  const limit = streamLimit(opts);
  const offset = Math.max(0, toInt(opts.offset));
  return resolveBase().then((base) => {
    const source = base.source;
    return Promise.all([
      linkedFor(opts, () => requireDeps().loadLinked([source.endpoint])),
      catalogScenes({
        endpoint: source.endpoint,
        ...libraryFlags(base.includeOwned),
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
      const items = markLocalPerformers(
        (result?.scenes ?? []).map((row) => catalogSceneItem(source, row)),
        linked
      );
      const count = toInt(result?.count);
      return {
        source: source,
        items: items,
        offset,
        limit,
        count,
        total: count,
        stored: count,
        complete: true,
        confirmedAt: 0,
        refreshed: false,
        exhaustive: true,
        window: storeWindow(count),
      };
    });
  });
}

/** What one page of the search window answers with. */
export interface SourceSearchResult {
  source: Source;
  /** The term and field this window was read for. */
  query: string;
  by: SearchBy;
  /** The stored window's write time; changes when a new source answer lands. */
  windowAt: number;
  items: CatalogItem[];
  /** The rows the filters leave in the window. */
  count: number;
  /** The same rows; the paged surfaces read `total`. */
  total: number;
  /** The source's own count for the term. */
  sourceTotal: number;
  /** The window the source answered (at most 100 rows). */
  fetched: number;
  offset: number;
  limit: number;
  complete: boolean;
  /** The filtered window's reach: what the pager draws. */
  window: CatalogWindow;
}

// The search mode: one queryScenes query by code or title, one page of it.
//
// It is the only dataset that is not read when the view opens (`viewDataKeys`
// leaves it out); the view reads it when the reader submits a term. The rows
// are stored in the source's date order; sorting is the view's business, over
// the window it already holds.
export function getSourceSearch(
  opts: DatasetOptions = {}
): Promise<SourceSearchResult> {
  const offset = Math.max(0, toInt(opts.offset));
  const limit = streamLimit(opts);
  // A submitted term asks the source and replaces its window; a filter, sort
  // or page turn reads the window the last submission stored.
  const refresh = opts.force === true;
  const query = String(opts.q ?? "").trim();
  const by = searchByOf(opts.by);
  return resolveBase().then((base) => {
    const source = base.source;
    return Promise.all([
      requireDeps().loadLinked([source.endpoint]),
      catalogSearch({
        endpoint: source.endpoint,
        q: query,
        by,
        criteria: base.criteria,
        ...libraryFlags(base.includeOwned),
        refresh,
        offset,
        limit,
        sort: opts.sort || "date",
        direction: opts.direction || "desc",
        seed: opts.seed || undefined,
      }),
    ]).then(([linked, result]) => {
      const items = markLocalPerformers(
        (result?.scenes ?? []).map((row) => catalogSceneItem(source, row)),
        linked
      );
      const count = toInt(result?.count);
      return {
        source,
        query,
        by,
        windowAt: toInt(result?.window_at),
        items,
        count,
        total: count,
        sourceTotal: toInt(result?.total),
        fetched: toInt(result?.fetched),
        offset,
        limit,
        complete: true,
        window: storeWindow(count),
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
