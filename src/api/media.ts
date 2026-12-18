/**
 * The scene's shots, its preview trailer and the image cache's batches.
 *
 * All of them are lookups, not downloads: the backend fetches on its own
 * schedule (the image cache, the shot pool, the `Trailer` task) because the
 * browser cannot reach the hosts with the headers they want. The cache
 * budgets ride with each call.
 */
import { readPluginSettingsOrEmpty } from "@/config/plugin-settings";
import { settingEnum, settingNumber } from "@/config/settings-registry";
import { runPluginOp, storeOp } from "./plugin-op";
import { runPluginTask } from "./tasks";

/** Why an empty shots answer is empty; `off` hides the tooltip. */
export type ShotsReason = "empty" | "nosource" | "withheld" | "off" | "";

export interface SceneShots {
  /**
   * The source endpoint the scene's page URL was mapped to: r18.dev's JSON or
   * data18's photo-list URL.
   */
  json_url: string;
  urls: string[];
  status: "ok" | "none" | "nosource" | "error" | "missing" | "off";
  /** The cause the backend decided, for the carousel's tooltip. */
  reason?: ShotsReason;
  /** The shots rule's display name, when one matched. */
  rule?: string;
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
  const settings = await readPluginSettingsOrEmpty();
  return settingNumber(settings, "trailersCacheMb");
}

/**
 * The trailer cache's state for one scene.
 *
 * This is a lookup, not a download: the carousel calls it when the reader
 * presses play and then polls it while a `Trailer` task streams the file, so
 * a 100 MB preview never blocks an operation and the progress bar survives
 * closing the dialog. The browser cannot fetch the file itself — data18 wants
 * a Referer it cannot send, and the reader may have no route to the host.
 */
export async function ensureTrailer(
  endpoint: string,
  sceneId: string,
  url?: string,
  force = false
): Promise<TrailerResult> {
  return storeOp<TrailerResult>("trailer.ensure", {
    endpoint,
    scene_id: sceneId,
    url,
    cache_mb: await trailerBudgetMb(),
    force,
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
  url: string,
  force = false
): Promise<string | null> {
  return runPluginTask("Trailer", {
    endpoint,
    scene_id: sceneId,
    url,
    cache_mb: await trailerBudgetMb(),
    force,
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
  force = false,
  link = ""
): Promise<SceneShots> {
  const settings = await readPluginSettingsOrEmpty();
  // Off means no plugin process and no source request at all. The other
  // scopes still ask: with trailers only the backend answers the preview and
  // no shots, and the dialog draws the trailer slide alone.
  const scope = settingEnum(settings, "mediaScope");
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
  return storeOp<SceneShots>("shots.fetch", {
    endpoint,
    scene_id: sceneId,
    force,
    ...(link.trim() ? { link: link.trim() } : {}),
    shots_cache_mb:
      Number.isFinite(shotsMb) && shotsMb > 0 ? shotsMb : undefined,
  });
}

/** One batch of image-cache URLs: the `image` mode's own channel. */
export interface ImageBatch {
  files?: Record<string, string>;
  errors?: Record<string, string>;
}

/**
 * What the backend resolves one image from: a stored row, never a URL.
 *
 * `image` and `icon` name one of the URLs stored on the scene row; the server
 * checks that the URL is there before fetching it.
 */
export interface ImageTarget {
  kind: "cover" | "performer" | "studio" | "image" | "icon";
  endpoint: string;
  /** The box id: scene, performer or studio. */
  id: string;
  /** The stored scene image or site icon URL; only those kinds carry one. */
  url?: string;
}

/**
 * Ask the backend to cache one batch of catalog images.
 *
 * `items` name stored rows, not URLs: the server reads the URL back from the
 * store, so a caller cannot point the fetch at another host. `limit` is how
 * many items this call may take; `enabled` lets a switch that turned off
 * mid-flight keep the batch from being fetched.
 */
export function ensureImages(input: {
  items: ImageTarget[];
  limit: number;
  cacheMb: number;
  enabled: boolean;
}): Promise<ImageBatch> {
  return runPluginOp<ImageBatch>({
    mode: "image",
    op: "image.ensure",
    payload: {
      items: input.items,
      limit: input.limit,
      cache_mb: input.cacheMb,
      enabled: input.enabled,
    },
  });
}

/**
 * Ask the backend to cache a scene's stored shots into the shot pool.
 *
 * The server reads `shots_json` off the scene row and walks the gallery
 * itself; no URL crosses the wire.
 */
export function cacheShots(input: {
  endpoint: string;
  sceneId: string;
  cacheMb: number;
}): Promise<{ files?: Record<string, string> }> {
  return storeOp<{ files?: Record<string, string> }>("shots.cache", {
    endpoint: input.endpoint,
    scene_id: input.sceneId,
    cache_mb: input.cacheMb,
  });
}
