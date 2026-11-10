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
import { PLUGIN_ID } from "@/constants";

const ASSET_ROOT = `/plugin/${PLUGIN_ID}/assets/`;
/** Matches the backend's own batch; the backend parallelises inside one op. */
const PREFETCH_BATCH = 6;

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
 * Queues source URLs for the background prefetch. The queue is drained one
 * operation at a time while the sync loop keeps going; a URL is attempted once
 * per session, and the backend remembers failures for an hour.
 */
export function prefetchImages(
  urls: readonly (string | null | undefined)[]
): void {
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
    const cfg = await readPluginSettings();
    const parsed = Number.parseInt(String(cfg.imageCacheMb ?? ""), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 512;
  } catch {
    return 512;
  }
}

async function runPrefetch(): Promise<void> {
  if (prefetching) return;
  prefetching = true;
  try {
    while (prefetchQueue.length) {
      const batch = prefetchQueue.splice(0, PREFETCH_BATCH);
      try {
        const result = await runPluginOp<{
          files?: Record<string, string>;
          errors?: Record<string, string>;
        }>({
          mode: "image",
          op: "image.ensure",
          payload: { urls: batch, cache_mb: await cacheMb() },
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
