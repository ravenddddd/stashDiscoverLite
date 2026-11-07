/**
 * The catalog half of the server-side store.
 *
 * The browser owns the box requests (it already has the rate limiter and the
 * 429 handling); Python owns the rows. These wrappers are the seam: a page is
 * fetched with `callBoxSceneList`, mapped by `toCatalogRows`, then upserted.
 */
import { runPluginOp } from "./plugin-op";
import type { BoxScenePage } from "./box-types";
import {
  type CatalogListRow,
  type CatalogSceneRow,
  toCatalogRows,
} from "@/data/catalog-rows";

export interface CatalogQuery {
  endpoint?: string;
  performer?: string;
  studio?: string;
  since?: string;
  missingOnly?: boolean;
  limit?: number;
  offset?: number;
}

export interface CatalogResult {
  count: number;
  /** Card projection; `catalogScene` reads the full row for the modal. */
  scenes: CatalogListRow[];
}

export interface SyncTarget {
  endpoint: string;
  kind: "performer" | "studio" | "recent" | "trending";
  targetId: string;
  cursorPage?: number;
  status?: string;
}

export interface SyncReport extends SyncTarget {
  cursorPage: number;
  status: "done" | "error" | "partial";
  error?: string;
  pages?: number;
  upserts?: number;
  lastSyncedAt?: number;
  lastFullAt?: number;
  startedAt?: number;
}

export async function catalogUpsert(
  endpoint: string,
  page: BoxScenePage | null | undefined
): Promise<{ upserted: number; known: number; errors: string[] }> {
  return runPluginOp({
    mode: "store",
    op: "catalog.upsert",
    payload: { endpoint, scenes: toCatalogRows(page) },
  });
}

export async function catalogQuery(
  query: CatalogQuery
): Promise<CatalogResult> {
  return runPluginOp({
    mode: "store",
    op: "catalog.query",
    payload: {
      endpoint: query.endpoint,
      performer: query.performer,
      studio: query.studio,
      since: query.since,
      missing_only: query.missingOnly === true,
      limit: query.limit,
      offset: query.offset,
    },
  });
}

export interface FilmSource {
  endpoint: string;
  id: string;
}

export interface CatalogFilm {
  key: string;
  /** owned | wanted | ignored | none (doc/schema.md, v13). */
  state: string;
  /** Every row of this film, the card being the first. */
  sources: FilmSource[];
  scene: CatalogListRow;
}

export interface FilmsResult {
  count: number;
  films: CatalogFilm[];
  /** The server capped its candidate set; `count` is the count within it. */
  truncated?: boolean;
}

/**
 * The same list, one entry per film.
 *
 * Rows that share a URL are one release on several sources; the server groups
 * them (doc/schema.md, v11) and reports the four states. This is the read the
 * tab uses: a film appears once, with its sources attached.
 */
export async function catalogFilms(query: CatalogQuery): Promise<FilmsResult> {
  return runPluginOp({
    mode: "store",
    op: "catalog.films",
    payload: {
      endpoint: query.endpoint,
      performer: query.performer,
      studio: query.studio,
      since: query.since,
      missing_only: query.missingOnly === true,
      limit: query.limit,
      offset: query.offset,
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

/** One box performer's profile, as the sync stored it. */
export interface CatalogPerformer {
  id: string;
  name: string;
  image: string;
  gender: string;
  birth_date: string;
  country: string;
  aliases: string[];
}

/**
 * The performer's profile fields from `box_performers`.
 *
 * Null means the catalog has never synced this performer; the caller keeps
 * whatever the card already carries.
 */
export async function catalogPerformer(
  endpoint: string,
  performerId: string
): Promise<CatalogPerformer | null> {
  const result = await runPluginOp<{
    performer: CatalogPerformer | null;
  }>({
    mode: "store",
    op: "catalog.performer",
    payload: { endpoint, performer_id: performerId },
  });
  return result?.performer ?? null;
}

/**
 * Re-read one scene from its source through the server.
 *
 * The server fetches the detail, maps it with the sync's own row mapper and
 * writes it to the catalog; the caller gets the refreshed card row back.
 */
export async function refreshBoxScene(input: {
  endpoint: string;
  apiKey?: string;
  sceneId: string;
}): Promise<CatalogListRow | null> {
  const result = await runPluginOp<{ scene: CatalogListRow | null }>({
    mode: "store",
    op: "box.refresh_scene",
    payload: {
      endpoint: input.endpoint,
      api_key: input.apiKey ?? "",
      scene_id: input.sceneId,
    },
  });
  return result?.scene ?? null;
}

export interface RankedFilm {
  rank: number;
  scene: CatalogListRow;
}

export interface RankSnapshot {
  id: number;
  endpoint: string;
  list: string;
  captured_at: number;
}

export interface RanksFilmsResult {
  snapshot: RankSnapshot | null;
  count: number;
  films: RankedFilm[];
}

/** The newest ranked list as card rows, in the source's order. */
export async function ranksFilms(
  endpoint: string,
  list = "trending",
  limit?: number
): Promise<RanksFilmsResult> {
  return runPluginOp({
    mode: "store",
    op: "ranks.films",
    payload: { endpoint, list, limit },
  });
}

export interface RankPerformer {
  id: string;
  name: string;
  image: string;
  gender: string;
  birth_date: string;
  country: string;
  /** How many of the snapshot's scenes the performer appears in. */
  scene_count: number;
}

export interface RanksPerformersResult {
  snapshot: RankSnapshot | null;
  count: number;
  performers: RankPerformer[];
}

/** The performers in the newest ranked list, in first-seen rank order. */
export async function ranksPerformers(
  endpoint: string,
  list = "trending",
  genders: string[] = [],
  limit?: number
): Promise<RanksPerformersResult> {
  return runPluginOp({
    mode: "store",
    op: "ranks.performers",
    payload: { endpoint, list, genders, limit },
  });
}

export interface SceneShots {
  /** The r18.dev JSON endpoint the scene's page URL was mapped to. */
  json_url: string;
  urls: string[];
  status: "ok" | "none" | "nosource" | "error" | "missing";
  fetched_at: number;
  cached: boolean;
  error?: string;
}

/**
 * Screenshot URLs for one scene: the backend rewrites the scene's r18.dev page
 * URL, fetches the JSON through the Stash host's network and caches the result
 * on the scene row.
 */
export async function sceneShots(
  endpoint: string,
  sceneId: string,
  force = false
): Promise<SceneShots> {
  return runPluginOp<SceneShots>({
    mode: "store",
    op: "shots.fetch",
    payload: { endpoint, scene_id: sceneId, force },
  });
}

/** Replace the library snapshot the catalog filters against. */
export async function replaceOwnedKeys(
  keys: readonly string[]
): Promise<{ count: number }> {
  return runPluginOp({
    mode: "store",
    op: "catalog.replace_owned",
    payload: { keys },
  });
}

/** The entities this plugin follows; the sync's auto-fetch list. */
export async function subscriptionsList(): Promise<
  Array<{
    entityType: string;
    localId: string;
    endpoint: string;
    stashId: string;
  }>
> {
  const result = await runPluginOp<{
    subscriptions?: Array<{
      entity_type?: string;
      local_id?: string;
      endpoint?: string;
      stash_id?: string;
    }>;
  }>({ mode: "store", op: "subscriptions.list", payload: {} });
  return (result?.subscriptions ?? []).map((row) => ({
    entityType: String(row.entity_type ?? ""),
    localId: String(row.local_id ?? ""),
    endpoint: String(row.endpoint ?? ""),
    stashId: String(row.stash_id ?? ""),
  }));
}

/**
 * Record one observation of a ranked list.
 *
 * The order is the information, so the caller sends it as it arrived; the
 * store skips the write when the list is unchanged.
 */
export async function captureRanks(
  endpoint: string,
  list: string,
  scenes: ReadonlyArray<{ id: string; rank: number }>
): Promise<{ captured: boolean; count: number }> {
  return runPluginOp({
    mode: "store",
    op: "ranks.capture",
    payload: { endpoint, list, scenes },
  });
}

export interface SyncPassResult {
  targets: number;
  pages: number;
  upserted: number;
  images: number;
  errors: string[];
}

/**
 * Ask the host to crawl.
 *
 * The pass runs in Python and reads everything it needs itself — Stash's
 * configured sources, the library, the subscriptions — so this carries no
 * credentials and the page makes no box requests at all.
 */
export async function runSyncPass(
  input: {
    maxPages?: number;
    perPage?: number;
    recentDays?: number;
    maxImages?: number;
  } = {}
): Promise<SyncPassResult> {
  return runPluginOp({
    mode: "store",
    op: "sync.run",
    payload: {
      max_pages: input.maxPages,
      per_page: input.perPage,
      recent_days: input.recentDays,
      max_images: input.maxImages,
    },
  });
}

export async function syncTargets(
  targets: readonly SyncTarget[]
): Promise<{ added: number; total: number }> {
  return runPluginOp({
    mode: "store",
    op: "sync.targets",
    payload: {
      targets: targets.map((target) => ({
        endpoint: target.endpoint,
        kind: target.kind,
        target_id: target.targetId,
      })),
    },
  });
}

export async function syncNext(endpoint?: string): Promise<{
  endpoint: string;
  kind: string;
  target_id: string;
  cursor_page: number;
} | null> {
  const result = await runPluginOp<{
    target: {
      endpoint: string;
      kind: string;
      target_id: string;
      cursor_page: number;
    } | null;
  }>({ mode: "store", op: "sync.next", payload: { endpoint } });
  return result?.target ?? null;
}

export async function syncReport(report: SyncReport): Promise<void> {
  await runPluginOp({
    mode: "store",
    op: "sync.report",
    payload: {
      endpoint: report.endpoint,
      kind: report.kind,
      target_id: report.targetId,
      cursor_page: report.cursorPage,
      last_synced_at: report.lastSyncedAt,
      last_full_at: report.lastFullAt,
      started_at: report.startedAt,
      pages: report.pages,
      upserts: report.upserts,
      status: report.status,
      error: report.error ?? "",
    },
  });
}
