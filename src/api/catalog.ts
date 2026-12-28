/**
 * The catalog's reads: the stored scenes every list draws.
 *
 * Everything that talks to a source happens in Python, so there is no "fetch a
 * page, then upsert it" half here. A row
 * is a card: `catalog.scenes` answers from the local catalog, `catalog.stream`
 * makes sure a source list is stored long enough to answer, and the background
 * tasks (`Sync`, `Scan`) are Stash jobs, not calls from this module. The
 * source's own records are `box-profiles` and `box-types`; the reader's marks
 * are `decisions`.
 */
import { storeOp } from "./plugin-op";
import type { CatalogListRow, CatalogSceneRow } from "@/data/catalog-rows";

interface CatalogScenesQuery {
  endpoint?: string;
  /** A box performer id. */
  performer?: string;
  /** A box studio id. */
  studio?: string;
  /** A box tag id (tags can be subscribed and opened like the others). */
  tag?: string;
  /** Box ids whose rows are unioned: one local entity linked to several. */
  performer_ids?: string[];
  studio_ids?: string[];
  tag_ids?: string[];
  /** Only rows of the performers/studios the reader follows. */
  subscribedOnly?: boolean;
  /**
   * The list's whole filter: the dialog's criteria plus the release window,
   * the scene state and the cache scope (see `features/filter/criteria`).
   */
  criteria?: Record<string, unknown>;
  /** Releases on or after this day. */
  since?: string;
  /** Stored rows the library already owns are skipped. */
  missingOnly?: boolean;
  /** Refresh the ownership mirror and mark rows the library owns. */
  includeOwned?: boolean;
  /** date (default), marked, duration, studio or code. */
  sort?: string;
  /** asc or desc (default). */
  direction?: "asc" | "desc";
  /** The shuffle seed, for `sort=random`. */
  seed?: number;
  /** Free-text search over the stored fields (see `backend/store/search.py`). */
  q?: string;
  limit?: number;
  offset?: number;
  /**
   * Answer from the stored rows only: no ownership or entity mirror refresh.
   * The page's first paint; the normal read follows and replaces it.
   */
  quick?: boolean;
}

export interface CatalogScenesResult {
  count: number;
  /** Rows the state filter took out of this view. */
  excluded_by_state?: number;
  scenes: CatalogListRow[];
}

/** The two snake_case library flags every catalog read carries. */
function libraryPayload(query: {
  missingOnly?: boolean;
  includeOwned?: boolean;
}): { missing_only: boolean; include_owned: boolean } {
  return {
    missing_only: query.missingOnly === true,
    include_owned: query.includeOwned === true,
  };
}

/** The local catalog read every view shares. */
export async function catalogScenes(
  query: CatalogScenesQuery
): Promise<CatalogScenesResult> {
  return storeOp("catalog.scenes", {
    endpoint: query.endpoint,
    performer: query.performer,
    studio: query.studio,
    tag: query.tag,
    performer_ids: query.performer_ids,
    studio_ids: query.studio_ids,
    tag_ids: query.tag_ids,
    subscribed_only: query.subscribedOnly === true,
    since: query.since,
    ...libraryPayload(query),
    sort: query.sort,
    direction: query.direction,
    seed: query.seed,
    q: query.q,
    criteria: query.criteria,
    limit: query.limit,
    offset: query.offset,
    quick: query.quick === true,
  });
}

interface CatalogStreamQuery {
  endpoint: string;
  /** `trend`, `latest`, or `entity:<performer|studio>:<box id>`. */
  stream: string;
  offset?: number;
  limit?: number;
  missingOnly?: boolean;
  /** Refresh the ownership mirror and mark rows the library owns. */
  includeOwned?: boolean;
  /** A stored-rows order (`cachedOnly` reads only); date is the default. */
  sort?: string;
  direction?: "asc" | "desc";
  /** The shuffle seed, for `sort=random`. */
  seed?: number;
  /** A stored-rows search (`cachedOnly` reads only). */
  q?: string;
  /**
   * The filter dialog's criteria, keyed by type. Local filters over stored
   * rows: asking for one makes the read cache-only on the server as well, so
   * a caller that sends them never gets a source page filtered afterwards.
   */
  /**
   * The entity whose "already in the library" count rides on this read. One
   * attach of Stash's database answers both, so the count and the "missing"
   * rows cannot come from different moments. A ranking read (the entity
   * page's hot tab) narrows the stored ranking to the same entity.
   */
  ownedEntity?: { kind: "performer" | "studio" | "tag"; boxIds: string[] };
  criteria?: Record<string, unknown>;
  /** Start the stream over (the manual refresh). */
  reset?: boolean;
  /**
   * Answer from the stored rows only: no ownership or entity mirror refresh,
   * no source head walk. The page's first paint; the normal read follows.
   */
  quick?: boolean;
}

/** One read's pager numbers, the single source the surfaces should consume. */
export interface CatalogWindow {
  /** Rows the read's filters leave in what the list can serve now. */
  matched: number;
  /** The furthest row this list can serve, in rows. */
  reach: number;
  /** `reach` is the list's true end; otherwise the index shows `~`/`?`. */
  whole: boolean;
  /** The source itself said there is no row past this list's end. */
  ended: boolean;
}

interface CatalogStreamResult {
  endpoint: string;
  stream: string;
  scenes: Array<CatalogListRow & { rank?: number }>;
  /** The rows this page's filters matched in the store. */
  count: number;
  /** The pager's window: the only numbers a surface should draw. */
  window?: CatalogWindow;
  fetched_at: number;
  /**
   * The source itself has no row past this list's end. A page the local
   * filters emptied is not one: the backend walks a few extra pages for the
   * requested slice before it answers.
   */
  ended?: boolean;
  /**
   * The stream's refresh interval had run out and the head was re-read on this
   * call, so the rows are page 1's whatever offset was asked for.
   */
  refreshed: boolean;
  /**
   * What this read knew about the library's ownership, when it asked for it:
   * the page marks its numbers with it instead of assuming the mirror worked.
   */
  owned?: CatalogOwned;
}

/** The mirror refresh a "missing" read performs, and the count beside it. */
interface CatalogOwned {
  refreshed?: boolean;
  detail?: string;
  /** Owned scenes for the entity the read named; 0 when it named none. */
  owned_count?: number;
}

/**
 * One slice of a source list, stored on demand.
 *
 * Server-side paging is deliberate: SQLite is already the cache, and a page
 * that stores its own would need a second expiry rule.
 */
export async function catalogStream(
  query: CatalogStreamQuery
): Promise<CatalogStreamResult> {
  return storeOp("catalog.stream", {
    endpoint: query.endpoint,
    stream: query.stream,
    offset: query.offset,
    limit: query.limit,
    ...libraryPayload(query),
    sort: query.sort,
    direction: query.direction,
    seed: query.seed,
    q: query.q,
    criteria: query.criteria,
    reset: query.reset === true,
    quick: query.quick === true,
    owned_entity: query.ownedEntity
      ? {
          kind: query.ownedEntity.kind,
          box_ids: query.ownedEntity.boxIds,
        }
      : undefined,
  });
}

/** What "scan for new releases" asked for and what it found. */
interface CatalogLatestResult {
  /** False when a full scan holds the stream; nothing was read. */
  ok: boolean;
  locked: boolean;
  /** Source pages read on this call (the walk stops at the first known page). */
  pages: number;
  /** Rows the entity gained: stored rows after, minus before. */
  added: number;
  /** The source's count for the entity, as this read saw it. */
  total: number;
  /** Rows the store holds for the entity, no filter. */
  rows: number;
  fetched_at: number;
}

/**
 * Re-read one entity's head now, as if its refresh interval had run out.
 *
 * The tab's "scan for new releases": the backend clears the stream's clock and
 * takes the TTL refresh's own path — pages from the head until one holds a row
 * the store already had — so a quiet day costs one request. The whole
 * filmography is `Scan`, a Stash task.
 */
export async function catalogLatest(query: {
  endpoint: string;
  stream: string;
}): Promise<CatalogLatestResult> {
  return storeOp<CatalogLatestResult>("catalog.latest", {
    endpoint: query.endpoint,
    stream: query.stream,
  });
}

/** One search on the source itself: the term and the page it answers. */
interface CatalogSearchQuery {
  endpoint: string;
  /** The term: matched against the scene code or title, per `by`. */
  q: string;
  /** Which scene field the source query filters on. */
  by?: "code" | "title";
  /** The page's filter criteria, the same shape the lists send. */
  criteria?: Record<string, unknown>;
  /** The library halves, so the read refreshes the mirrors it filters by. */
  missingOnly?: boolean;
  includeOwned?: boolean;
  /** A submitted term: read the source and replace its stored window. */
  refresh?: boolean;
  /** One page of the window, and the order to read it in. */
  offset?: number;
  limit?: number;
  sort?: string;
  direction?: string;
  seed?: number;
}

interface CatalogSearchResult {
  endpoint: string;
  /** The rows the filters leave in the window. */
  count: number;
  /** The source's total for the term, not the window it served. */
  total: number;
  /** The window the source answered (at most 100 rows). */
  fetched: number;
  offset: number;
  limit: number;
  /** The stored window's write time; changes when a new source answer lands. */
  window_at?: number;
  /** One page of the filtered window. */
  scenes: CatalogListRow[];
}

/**
 * One source scene query by code or title, one page of it.
 *
 * The catalog only holds what Sync crawled, so a scene with no subscribed
 * performer is invisible to a stored-rows search. This asks the source with
 * `queryScenes` on the `code` or `title` criterion and one request answers
 * both the count and the page. The rows are stored like any other source
 * page, so the cards, their covers and the dialog read them the same way.
 */
export async function catalogSearch(
  query: CatalogSearchQuery
): Promise<CatalogSearchResult> {
  return storeOp<CatalogSearchResult>("catalog.search", {
    endpoint: query.endpoint,
    q: query.q,
    by: query.by,
    criteria: query.criteria,
    ...libraryPayload(query),
    refresh: query.refresh,
    offset: query.offset,
    limit: query.limit,
    sort: query.sort,
    direction: query.direction,
    seed: query.seed,
  });
}

/**
 * One catalog row, for opening a scene without asking the box.
 *
 * Null means the scene is not in the catalog (not synced yet, or removed);
 * the caller keeps whatever the card already carries.
 */
export async function catalogScene(
  endpoint: string,
  sceneId: string
): Promise<CatalogSceneRow | null> {
  const result = await storeOp<{ scene: CatalogSceneRow | null }>(
    "catalog.scene",
    { endpoint, scene_id: sceneId }
  );
  return result?.scene ?? null;
}

/**
 * Re-read one scene from its source through the server.
 *
 * The server fetches the detail, maps it with the sync's own row mapper and
 * writes it to the catalog; the caller gets the refreshed card row back.
 */
export async function refreshBoxScene(input: {
  endpoint: string;
  sceneId: string;
}): Promise<CatalogListRow | null> {
  const result = await storeOp<{ scene: CatalogListRow | null }>(
    "box.refresh_scene",
    {
      endpoint: input.endpoint,
      scene_id: input.sceneId,
    }
  );
  return result?.scene ?? null;
}

/**
 * The box entities a filter picker offers for one source and kind.
 *
 * The picker compares box ids (a scene row's links are box ids), so the store
 * answers with its own entities, ordered by how many stored scenes carry
 * them. `scope` applies the list's criteria so the picker offers the entities
 * of the rows on screen.
 */
export function catalogEntities<T = unknown>(input: {
  endpoint: string;
  kind: string;
  q?: string;
  limit?: number;
  scope?: Record<string, unknown>;
}): Promise<T> {
  return storeOp<T>("catalog.entities", {
    ...(input.scope ?? {}),
    endpoint: input.endpoint,
    kind: input.kind,
    q: input.q ?? "",
    limit: input.limit ?? 200,
  });
}
