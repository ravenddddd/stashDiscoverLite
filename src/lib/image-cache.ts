/**
 * The browser side of the local image cache.
 *
 * Covers, performer photos and studio logos are fetched by the Python half
 * during a sync and
 * written under the plugin's `assets/cache/`, which Stash's plugin-asset route
 * serves. This module remembers which source URL has a local file — seeded from
 * the catalog rows the server already annotated — and carries the background
 * prefetch that fills the cache while the sync runs.
 *
 * Rendering is deliberately synchronous: a component asks `localImage(url)` and
 * falls back to the source URL when the file is not there yet. There is no
 * on-render download and no swap when a file lands later; the next load of the
 * list picks up the local path from the catalog row.
 */
import { runPluginOp } from "@/api/plugin-op";
import { readPluginSettings } from "@/config/plugin-settings";
import { settingBool, settingNumber } from "@/config/settings-registry";
import { PLUGIN_ID } from "@/constants";

const ASSET_ROOT = `/plugin/${PLUGIN_ID}/assets/`;
/**
 * The backend's per-op cap. One `image.ensure` is a fresh plugin process, so
 * the batch is as large as the server accepts; the fetch itself is parallel
 * inside that process.
 */
const PREFETCH_BATCH = 20;

const locals = new Map<string, string>();
const prefetchSeen = new Set<string>();
const prefetchQueue: string[] = [];

let prefetching = false;

/** Seeds the map from a catalog row; empty paths are ignored. */
export function noteImage(
  url: string | null | undefined,
  relPath: string | null | undefined
): void {
  if (!url || !relPath || locals.has(url)) return;
  locals.set(url, relPath);
}

/** The local asset URL, or undefined while the image is not cached yet. */
export function localImage(url: string | null | undefined): string | undefined {
  const relPath = url ? locals.get(url) : undefined;
  return relPath ? ASSET_ROOT + relPath : undefined;
}

/**
 * Whether the cache may take new images, from the `imageCacheEnabled` setting.
 *
 * `null` means "not read yet"; the first prefetch starts the read and assumes
 * on until it answers. `setImageCacheEnabled` is what the settings page calls
 * the moment its switch changes, so this session follows without a reload.
 */
let enabled: boolean | null = null;

export function setImageCacheEnabled(on: boolean): void {
  enabled = on;
}

function ensureEnabled(): void {
  if (enabled !== null) return;
  enabled = true;
  readPluginSettings()
    .then((cfg) => {
      enabled = settingBool(cfg, "imageCacheEnabled");
    })
    .catch(() => undefined);
}

/** The `shotsCacheMb` setting, clamped the way the backend clamps it. */
async function shotsCacheMb(): Promise<number> {
  try {
    return settingNumber(await readPluginSettings(), "shotsCacheMb");
  } catch {
    return settingNumber(null, "shotsCacheMb");
  }
}

/**
 * Downloads the probe's shot URLs into the shot pool and records their local
 * paths.
 *
 * The modal calls this when a `route: auto` gallery does not load here; the
 * URLs stay in the slide list and rendering picks the local file up through
 * `localImage`. Batches match the shot pool's 20-URL limit. A failed batch
 * leaves those URLs on their source (the fallback the route asked for).
 */
export async function ensureShotImages(
  urls: readonly (string | null | undefined)[]
): Promise<void> {
  const wanted: string[] = [];
  for (const raw of urls) {
    const url = raw?.trim();
    if (!url || locals.has(url) || !/^https?:\/\//i.test(url)) continue;
    wanted.push(url);
  }
  if (!wanted.length) return;
  const mb = await shotsCacheMb();
  for (let start = 0; start < wanted.length; start += 20) {
    try {
      const result = await runPluginOp<{ files?: Record<string, string> }>({
        mode: "store",
        op: "shots.cache",
        payload: {
          urls: wanted.slice(start, start + 20),
          cache_mb: mb,
        },
      });
      for (const [url, relPath] of Object.entries(result?.files ?? {})) {
        noteImage(url, relPath);
      }
    } catch {
      // Best effort: the caller still has the source URLs.
    }
  }
}

/**
 * Queues source URLs for the background prefetch. The queue is drained one
 * operation at a time while the sync loop keeps going; a URL is attempted once
 * per session, and the backend remembers failures for an hour.
 *
 * With the cache switched off nothing is queued: the lists fall back to the
 * source's own URLs and the cached files already on disk stay in use.
 */
export function prefetchImages(
  urls: readonly (string | null | undefined)[]
): void {
  ensureEnabled();
  if (enabled === false) return;
  for (const raw of urls) {
    const url = raw?.trim();
    if (!url || locals.has(url) || prefetchSeen.has(url)) continue;
    prefetchSeen.add(url);
    prefetchQueue.push(url);
  }
  void runPrefetch();
}

/**
 * The image cache budget, from the plugin setting.
 *
 * The backend enforces it (it is the one that writes the files); the page only
 * passes the number so the trim uses what the reader set. Read on every batch
 * rather than remembered here: `readPluginSettings` is already the cache, and
 * it is the copy a settings write updates — a second copy in this module went
 * stale, so a budget changed on the settings page did not reach the trim until
 * the page was reloaded.
 */
async function cacheMb(): Promise<number> {
  try {
    return settingNumber(await readPluginSettings(), "imageCacheMb");
  } catch {
    return settingNumber(null, "imageCacheMb");
  }
}

async function runPrefetch(): Promise<void> {
  if (prefetching) return;
  prefetching = true;
  try {
    while (prefetchQueue.length) {
      // The switch may have turned off while a batch was in flight.
      const on = enabled !== false;
      if (!on) {
        prefetchQueue.length = 0;
        break;
      }
      const batch = prefetchQueue.splice(0, PREFETCH_BATCH);
      try {
        const result = await runPluginOp<{
          files?: Record<string, string>;
          errors?: Record<string, string>;
        }>({
          mode: "image",
          op: "image.ensure",
          payload: {
            urls: batch,
            // The server's default batch is smaller; it reads this as the
            // count to take from `urls`.
            limit: PREFETCH_BATCH,
            cache_mb: await cacheMb(),
            enabled: on,
          },
        });
        for (const [url, relPath] of Object.entries(result?.files ?? {})) {
          if (relPath && !locals.has(url)) locals.set(url, relPath);
        }
      } catch {
        // Best effort: the next sync asks again in a new session.
      }
    }
  } finally {
    prefetching = false;
  }
}
