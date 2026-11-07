/**
 * The catalog half of the server-side store: the reads a page makes.
 *
 * Everything that talks to a source happens in Python (doc/architecture.md,
 * invariant 1), so there is no "fetch a page, then upsert it" half left here —
 * the sync writes the rows, and this module only asks the store for them.
 */
import { runPluginOp } from "./plugin-op";
import type { CatalogListRow, CatalogSceneRow } from "@/data/catalog-rows";

export interface CatalogQuery {
  endpoint?: string;
  performer?: string;
  studio?: string;
  since?: string;
  /** Hide releases dated after this day; a feed ordered newest-first is
   * otherwise all pre-orders. */
  until?: string;
  /** Hide rows a stream fetched — `trending` for the feed, whose rows exist
   * only so the ranking has cards. */
  excludeOrigin?: string;
  missingOnly?: boolean;
  limit?: number;
  offset?: number;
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
      until: query.until,
      exclude_origin: query.excludeOrigin,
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
