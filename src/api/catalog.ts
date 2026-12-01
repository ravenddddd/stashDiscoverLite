/**
 * The server-side store: the reads and the decisions a page makes.
 *
 * Everything that talks to a source happens in Python (doc/architecture.md,
 * invariant 1), so there is no "fetch a page, then upsert it" half here. A row
 * is a card: `catalog.scenes` answers from the local catalog, `catalog.stream`
 * makes sure a source list is stored long enough to answer, and the background
 * tasks (`Sync`, `Scan`) are Stash jobs, not calls from this module.
 */
import { PLUGIN_ID } from "@/constants";
import { readPluginSettings } from "@/config/plugin-settings";
import { settingNumber } from "@/config/settings-registry";
import { callGQL } from "./stash";
import { runPluginOp } from "./plugin-op";
import type { CatalogListRow, CatalogSceneRow } from "@/data/catalog-rows";

export interface CatalogScenesQuery {
  endpoint?: string;
  /** A box performer id. */
  performer?: string;
  /** A box studio id. */
  studio?: string;
  /** A box tag id (v23: tags can be subscribed and opened like the others). */
  tag?: string;
  /** Box ids whose rows are unioned: one local entity linked to several. */
  performer_ids?: string[];
  studio_ids?: string[];
  tag_ids?: string[];
  /** Only rows of the performers/studios the reader follows. */
  subscribedOnly?: boolean;
  /** The filter dialog's criteria, keyed by type (a stored-rows filter). */
  criteria?: Record<string, unknown>;
  /** Releases on or after this day. */
  since?: string;
  /** Drop rows dated after today, and rows with no date. */
  releasedOnly?: boolean;
  /** Stored rows the library already owns are skipped. */
  missingOnly?: boolean;
  includeIgnored?: boolean;
  onlyWanted?: boolean;
  onlyIgnored?: boolean;
  /** The "normal" half of the tri-state filter: drop wanted rows. */
  excludeWanted?: boolean;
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
  /** Rows the ignore filter took out of this view. */
  hidden_ignored?: number;
  scenes: CatalogListRow[];
}

/** The local catalog read every view shares. */
export async function catalogScenes(
  query: CatalogScenesQuery
): Promise<CatalogScenesResult> {
  return runPluginOp({
    mode: "store",
    op: "catalog.scenes",
    payload: {
      endpoint: query.endpoint,
      performer: query.performer,
      studio: query.studio,
      tag: query.tag,
      performer_ids: query.performer_ids,
      studio_ids: query.studio_ids,
      tag_ids: query.tag_ids,
      subscribed_only: query.subscribedOnly === true,
      since: query.since,
      released_only: query.releasedOnly === true,
      missing_only: query.missingOnly === true,
      include_ignored: query.includeIgnored === true,
      only_wanted: query.onlyWanted === true,
      only_ignored: query.onlyIgnored === true,
      exclude_wanted: query.excludeWanted === true,
      sort: query.sort,
      direction: query.direction,
      seed: query.seed,
      q: query.q,
      criteria: query.criteria,
      limit: query.limit,
      offset: query.offset,
      quick: query.quick === true,
    },
  });
}

export interface CatalogStreamQuery {
  endpoint: string;
  /** `trend`, `latest`, or `entity:<performer|studio>:<box id>`. */
  stream: string;
  offset?: number;
  limit?: number;
  includeUpcoming?: boolean;
  missingOnly?: boolean;
  /** Read the stored rows only; no source walk or head refresh. */
  cachedOnly?: boolean;
  includeIgnored?: boolean;
  onlyWanted?: boolean;
  onlyIgnored?: boolean;
  /** The "normal" half of the tri-state filter: drop wanted rows. */
  excludeWanted?: boolean;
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
   * rows cannot come from different moments.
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

export interface CatalogStreamResult {
  endpoint: string;
  stream: string;
  scenes: Array<CatalogListRow & { rank?: number }>;
  count: number;
  hidden_ignored: number;
  /** The count the source reported, cached until the stream's clock runs out. */
  total: number;
  /** Of those, the ones already released. */
  released_total: number | null;
  /** Source pages stored so far. */
  pages: number;
  /** Rows those pages hold — the range the pager may jump within. */
  stored: number;
  /**
   * Ranking reads only: the rows the request's filters (missing, released,
   * decision) leave in the stored ranking. A trend page's `count` is the
   * page's own length, so a decision view's size is read from here.
   */
  matched?: number | null;
  fetched_at: number;
  /**
   * The store holds the list whole. For an entity that is judged by rows
   * (`rows >= total`), not pages — new releases push the old pages down and a
   * page count says nothing after that.
   */
  complete: boolean;
  /**
   * The source itself has no row past this list's end. A page the local
   * filters emptied is not one: the backend walks a few extra pages for the
   * requested slice before it answers.
   */
  ended?: boolean;
  /** Rows stored for the entity, no filter; null for the view lists. */
  rows?: number | null;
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
export interface CatalogOwned {
  refreshed?: boolean;
  detail?: string;
  /** Owned scenes for the entity the read named; 0 when it named none. */
  owned_count?: number;
}

/**
 * One slice of a source list, stored on demand.
 *
 * Server-side paging is deliberate: SQLite is already the cache, and a page
 * that stores its own would need a second expiry rule (doc/architecture.md §8).
 */
export async function catalogStream(
  query: CatalogStreamQuery
): Promise<CatalogStreamResult> {
  return runPluginOp({
    mode: "store",
    op: "catalog.stream",
    payload: {
      endpoint: query.endpoint,
      stream: query.stream,
      offset: query.offset,
      limit: query.limit,
      include_upcoming: query.includeUpcoming === true,
      missing_only: query.missingOnly === true,
      cached_only: query.cachedOnly === true,
      include_ignored: query.includeIgnored === true,
      only_wanted: query.onlyWanted === true,
      only_ignored: query.onlyIgnored === true,
      exclude_wanted: query.excludeWanted === true,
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
    },
  });
}

/** What "scan for new releases" asked for and what it found. */
export interface CatalogLatestResult {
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
  return runPluginOp<CatalogLatestResult>({
    mode: "store",
    op: "catalog.latest",
    payload: { endpoint: query.endpoint, stream: query.stream },
  });
}

/** One search on the source itself: the term and the page it answers. */
export interface CatalogSearchQuery {
  endpoint: string;
  /** The term: the source matches it against title, code, performers, studio. */
  q: string;
  /** The window to ask for; the source caps a page at 100. */
  perPage?: number;
}

export interface CatalogSearchResult {
  endpoint: string;
  /** The source's total for the term, not the rows this page carries. */
  count: number;
  /** The page, in the source's relevance order. */
  scenes: CatalogListRow[];
}

/**
 * The source's own full-text search, one page of it.
 *
 * The catalog only holds what Sync crawled, so a film with no subscribed
 * performer is invisible to a stored-rows search. This asks the source:
 * `searchScenes` matches every token against the scene's title, code, date,
 * performers and studio (aliases included), and one request answers both the
 * count and the page. The rows are stored like any other source page, so the
 * cards, their covers and the dialog read them the same way.
 */
export async function catalogSearch(
  query: CatalogSearchQuery
): Promise<CatalogSearchResult> {
  return runPluginOp<CatalogSearchResult>({
    mode: "store",
    op: "catalog.search",
    payload: {
      endpoint: query.endpoint,
      q: query.q,
      per_page: query.perPage,
    },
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
  const result = await runPluginOp<{ scene: CatalogSceneRow | null }>({
    mode: "store",
    op: "catalog.scene",
    payload: { endpoint, scene_id: sceneId },
  });
  return result?.scene ?? null;
}

/**
 * The performer page's full profile, fetched from the source when the page
 * opens and cached server-side. `catalog.performer` keeps the card fields.
 */
export interface BoxPerformerProfile {
  id: string;
  name?: string;
  image?: string;
  gender?: string;
  birth_date?: string;
  country?: string;
  aliases?: string[];
  ethnicity?: string;
  hair_color?: string;
  eye_color?: string;
  height?: number;
  band_size?: number;
  cup_size?: string;
  waist_size?: number;
  hip_size?: number;
  breast_type?: string;
  tattoos?: Array<{ location?: string; description?: string }>;
  piercings?: Array<{ location?: string; description?: string }>;
  career_start_year?: number;
  career_end_year?: number;
  disambiguation?: string;
}

/** A performer in the stored ranking. */
export interface TrendPerformer {
  id: string;
  name: string;
  image: string;
  /** The cached file for `image`, when the plugin has downloaded it. */
  image_local?: string;
  gender: string;
  birth_date: string;
  country: string;
  /** How many of the ranking's scenes the performer appears in. */
  scene_count: number;
}

/** The scene conditions the ranking's performers are derived under. */
export interface TrendPerformerFilters {
  includeUpcoming?: boolean;
  missingOnly?: boolean;
  onlyWanted?: boolean;
  onlyIgnored?: boolean;
  excludeWanted?: boolean;
}

/**
 * The performers in the stored ranking, by how much of it they carry.
 *
 * This is a local read: the ranking was written by `catalog.stream`. The
 * filters are the ranking read's own, so the performers are drawn from the
 * same trending scenes the films list would show.
 */
export async function catalogTrendPerformers(
  endpoint: string,
  genders: string[] = [],
  limit = 24,
  q?: string,
  filters: TrendPerformerFilters = {}
): Promise<TrendPerformer[]> {
  const result = await runPluginOp<{ performers: TrendPerformer[] }>({
    mode: "store",
    op: "catalog.trend_performers",
    payload: {
      endpoint,
      genders,
      limit,
      q,
      include_upcoming: filters.includeUpcoming === true,
      missing_only: filters.missingOnly === true,
      only_wanted: filters.onlyWanted === true,
      only_ignored: filters.onlyIgnored === true,
      exclude_wanted: filters.excludeWanted === true,
    },
  });
  return result?.performers ?? [];
}

/** A performer the stored scenes carry, with how many of them they are in. */
export interface CachedPerformer {
  id: string;
  name: string;
  image: string;
  /** The cached file for `image`, when the plugin has downloaded it. */
  image_local?: string;
  gender: string;
  birth_date: string;
  country: string;
  /** How many cached scenes the performer appears in. */
  scene_count: number;
}

/** The scene conditions the cached performers are derived under. */
export interface CachedPerformerFilters {
  includeUpcoming?: boolean;
  includeIgnored?: boolean;
  onlyWanted?: boolean;
  onlyIgnored?: boolean;
  excludeWanted?: boolean;
}

/**
 * The performers in the plugin's stored catalog, by cached scene count.
 *
 * This is a local read over the whole catalog for the source — no source
 * request. The scene filters are the cached films list's own.
 */
export async function catalogCachedPerformers(
  endpoint: string,
  q?: string,
  limit = 2000,
  filters: CachedPerformerFilters = {}
): Promise<CachedPerformer[]> {
  const result = await runPluginOp<{ performers: CachedPerformer[] }>({
    mode: "store",
    op: "catalog.cached_performers",
    payload: {
      endpoint,
      q,
      limit,
      released_only: filters.includeUpcoming !== true,
      include_ignored: filters.includeIgnored === true,
      only_wanted: filters.onlyWanted === true,
      only_ignored: filters.onlyIgnored === true,
      exclude_wanted: filters.excludeWanted === true,
    },
  });
  return result?.performers ?? [];
}
/**
 * The performer's profile fields from `box_performers`.
 *
 * Null means the catalog has never synced this performer; the caller keeps
 * whatever the card already carries.
 */
/**
 * The extended profile for a performer who is not in the library.
 *
 * The server answers from its cache when it has a recent copy; otherwise it
 * asks the source once and stores the answer.
 */
export async function boxPerformerProfile(
  endpoint: string,
  performerId: string,
  force = false
): Promise<BoxPerformerProfile | null> {
  const result = await runPluginOp<{
    performer: BoxPerformerProfile | null;
  }>({
    mode: "store",
    op: "box.profile",
    payload: { endpoint, performer_id: performerId, force },
  });
  return result?.performer ?? null;
}

/** A studio's page fields, as the source answered them. */
export interface BoxStudioProfile {
  id: string;
  name?: string;
  image?: string;
  aliases?: string[];
  urls?: string[];
  parent?: { id?: string; name?: string } | null;
}

/** A tag's page fields, as the source answered them. */
export interface BoxTagProfile {
  id: string;
  name?: string;
  description?: string;
  aliases?: string[];
  category?: { id?: string; name?: string } | null;
}

/**
 * The extended profile for a tag that is not in the library.
 *
 * Same shape as the other two: a recent answer comes from the store, an old
 * one asks the source once.
 */
export async function boxTagProfile(
  endpoint: string,
  tagId: string,
  force = false
): Promise<BoxTagProfile | null> {
  const result = await runPluginOp<{
    tag: BoxTagProfile | null;
  }>({
    mode: "store",
    op: "box.tag",
    payload: { endpoint, tag_id: tagId, force },
  });
  return result?.tag ?? null;
}

/**
 * The extended profile for a studio who is not in the library.
 *
 * Same shape as the performer's: the server answers from its cache when it has
 * a recent copy, otherwise it asks the source once and stores the answer.
 */
export async function boxStudioProfile(
  endpoint: string,
  studioId: string,
  force = false
): Promise<BoxStudioProfile | null> {
  const result = await runPluginOp<{
    studio: BoxStudioProfile | null;
  }>({
    mode: "store",
    op: "box.studio",
    payload: { endpoint, studio_id: studioId, force },
  });
  return result?.studio ?? null;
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
  const result = await runPluginOp<{ scene: CatalogListRow | null }>({
    mode: "store",
    op: "box.refresh_scene",
    payload: {
      endpoint: input.endpoint,
      scene_id: input.sceneId,
    },
  });
  return result?.scene ?? null;
}

// ─── Decisions: ignored / wanted ──────────────────────────────────────────

export type DecisionKind = "ignored" | "wanted";

export interface Decision {
  kind: DecisionKind;
  /** `<endpoint>:<box scene id>`, lower-cased. */
  key: string;
  created_at: number;
}

export async function decisionsList(kind?: DecisionKind): Promise<Decision[]> {
  const result = await runPluginOp<{ decisions: Decision[] }>({
    mode: "store",
    op: "decisions.list",
    payload: kind ? { kind } : {},
  });
  return result?.decisions ?? [];
}

export async function decisionSet(
  kind: DecisionKind,
  endpoint: string,
  sceneId: string
): Promise<{ kind: string; key: string }> {
  return runPluginOp({
    mode: "store",
    op: "decisions.set",
    payload: { kind, endpoint, scene_id: sceneId },
  });
}

export async function decisionClear(
  kind: DecisionKind,
  endpoint: string,
  sceneId: string
): Promise<{ kind: string; key: string; removed: number }> {
  return runPluginOp({
    mode: "store",
    op: "decisions.clear",
    payload: { kind, endpoint, scene_id: sceneId },
  });
}

// ─── Scheduling ───────────────────────────────────────────────────────────

export interface SyncStatus {
  /** The subscription feed is older than its window. */
  due: boolean;
  /** The oldest group's timestamp, 0 when nothing has ever run. */
  at: number;
  age_ms: number | null;
  keys: string[];
}

/** The page-open due check (`syncEnabled` only governs the heartbeat). */
export async function syncStatus(): Promise<SyncStatus> {
  return runPluginOp<SyncStatus>({
    mode: "store",
    op: "sync.status",
    payload: {},
  });
}

/**
 * Queue a Stash plugin task. The work, its progress and its cancel button are
 * all Stash's (`runPluginTask` → JobManager).
 */
/** The downloader's categories and default save path (qB; empty otherwise). */
export interface DownloadCategories {
  categories: Array<{ name: string; savePath: string }>;
  defaultPath: string;
}

export async function downloaderCategories(): Promise<DownloadCategories> {
  return runPluginOp<DownloadCategories>({
    mode: "store",
    op: "downloader.categories",
    payload: {},
  });
}

export async function runPluginTask(
  task: "Sync" | "Scan" | "Trailer" | "ClearFields",
  args: Record<string, unknown> = {}
): Promise<string | null> {
  const data = await callGQL<{ runPluginTask: string }>(
    "mutation($id:ID!,$t:String,$m:Map){runPluginTask(plugin_id:$id,task_name:$t,args_map:$m)}",
    { id: PLUGIN_ID, t: task, m: args }
  );
  return data?.runPluginTask ?? null;
}

/** The scope string `Scan` expects for one entity (all its ids, sorted). */
export function scanScope(
  endpoint: string,
  entityType: "performer" | "studio" | "tag",
  stashIds: readonly string[]
): string {
  const ids = [
    ...new Set(stashIds.map((id) => String(id ?? "").trim()).filter(Boolean)),
  ].sort();
  return `entity:${endpoint}|${entityType}|${ids.join(",")}`;
}

export interface SceneShots {
  /**
   * The source endpoint the scene's page URL was mapped to: r18.dev's JSON or
   * data18's photo-list URL.
   */
  json_url: string;
  urls: string[];
  status: "ok" | "none" | "nosource" | "error" | "missing" | "off";
  fetched_at: number;
  cached: boolean;
  error?: string;
  /**
   * The rule's policy for `urls`: `always` means the backend already answered
   * with local assets; `auto` means the page probes them first.
   */
  cache?: "auto" | "always" | "";
  /**
   * What the page should do with `urls`: `auto` probes and falls back to the
   * shot cache, `cache` answered with local assets, `direct` is source only.
   */
  route?: "auto" | "direct" | "cache";
  /** The preview mp4 (DMM's free preview or data18's), when it has one. */
  trailer?: string;
  /** The cached local file for `trailer`, once it has been downloaded. */
  trailer_local?: string;
}

export interface TrailerResult {
  url: string;
  /**
   * `ok` has the local file in `url`; `downloading` carries `bytes`/`total`;
   * `ready` means a `Trailer` task should fetch it; `error` keeps a failed
   * preview out of the way for an hour.
   */
  status:
    | "ok"
    | "downloading"
    | "ready"
    | "none"
    | "nosource"
    | "error"
    | "missing"
    | "off";
  cached?: boolean;
  error?: string;
  /** The upstream mp4, for `ready` and `downloading`. */
  source?: string;
  /** Bytes received and the expected total while `downloading` (0 = unknown). */
  bytes?: number;
  total?: number;
}

/** The trailer cache budget from the plugin settings. */
async function trailerBudgetMb(): Promise<number> {
  let settings: Record<string, unknown> = {};
  try {
    settings = await readPluginSettings();
  } catch {
    // The backend's default budget answers.
  }
  return settingNumber(settings, "trailersCacheMb");
}

/**
 * The trailer cache's state for one scene.
 *
 * This is a lookup, not a download: the carousel calls it when the reader
 * presses play and then polls it while a `Trailer` task streams the file, so
 * a 100 MB preview never blocks an operation and the progress bar survives
 * closing the modal. The browser cannot fetch the file itself — data18 wants
 * a Referer it cannot send, and the reader may have no route to the host.
 */
export async function ensureTrailer(
  endpoint: string,
  sceneId: string,
  url?: string
): Promise<TrailerResult> {
  return runPluginOp<TrailerResult>({
    mode: "store",
    op: "trailer.ensure",
    payload: {
      endpoint,
      scene_id: sceneId,
      url,
      cache_mb: await trailerBudgetMb(),
    },
  });
}

/**
 * Queue the Stash job that downloads one preview into the cache.
 *
 * The download is a task rather than an operation because Stash's job queue
 * carries the progress (the plugin writes `\\x01p\\x02` lines on stderr) and
 * a cancel button; the returned job id is only informational, the carousel
 * watches `ensureTrailer` instead.
 */
export async function downloadTrailer(
  endpoint: string,
  sceneId: string,
  url: string
): Promise<string | null> {
  return runPluginTask("Trailer", {
    endpoint,
    scene_id: sceneId,
    url,
    cache_mb: await trailerBudgetMb(),
  });
}

/**
 * Screenshot URLs for one scene: the backend rewrites the scene's r18.dev (or
 * data18) page URL, fetches the gallery through the Stash host's network and
 * caches the result on the scene row.
 *
 * The data18 image host needs a data18 Referer, so the backend downloads those
 * images into the plugin's own image cache and answers with local asset URLs.
 * The image cache's own switch and budget travel with the request.
 */
export async function sceneShots(
  endpoint: string,
  sceneId: string,
  force = false
): Promise<SceneShots> {
  let settings: Record<string, unknown> = {};
  try {
    settings = await readPluginSettings();
  } catch {
    // The backend's defaults answer when the settings cannot be read.
  }
  // Off means no plugin process and no source request at all. The other
  // scopes still ask: with trailers only the backend answers the preview and
  // no shots, and the modal draws the trailer slide alone.
  const scope = String(settings.mediaScope ?? "all")
    .trim()
    .toLowerCase();
  if (scope === "off") {
    return {
      json_url: "",
      urls: [],
      status: "off",
      fetched_at: 0,
      cached: false,
    };
  }
  const shotsMb = settingNumber(settings, "shotsCacheMb");
  return runPluginOp<SceneShots>({
    mode: "store",
    op: "shots.fetch",
    payload: {
      endpoint,
      scene_id: sceneId,
      force,
      shots_cache_mb:
        Number.isFinite(shotsMb) && shotsMb > 0 ? shotsMb : undefined,
    },
  });
}
