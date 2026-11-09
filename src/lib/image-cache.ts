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
/** One reconcile per session; a plugin update wipes the cache directory. */
const RECONCILE_KEY = "SDR:imagesReconciledAt";
const RECONCILE_EVERY_MS = 6 * 3600 * 1000;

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
 * Points `img` at the local file when the sync downloaded one, else at the
 * source URL, else at `fallback` (a letter avatar). A failed load falls back
 * once; the negative cache keeps a broken URL from being retried.
 */
export function cacheImage(
  img: HTMLImageElement,
  url?: string | null,
  fallback?: string | null
): void {
  const source = url || "";
  const alt = fallback || "";
  img.src = (source && localImage(source)) || source || alt;
  if (alt) {
    img.onerror = function () {
      if (this.src !== alt) this.src = alt;
    };
  }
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
 * passes the number so the trim uses what the reader set.
 */
let cacheMbValue: number | null = null;
async function cacheMb(): Promise<number> {
  if (cacheMbValue !== null) return cacheMbValue;
  try {
    const cfg = await readPluginSettings();
    const parsed = Number.parseInt(String(cfg.imageCacheMb ?? ""), 10);
    cacheMbValue = Number.isFinite(parsed) && parsed > 0 ? parsed : 512;
  } catch {
    cacheMbValue = 512;
  }
  return cacheMbValue;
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

export interface CacheProgress {
  cached: number;
  failed: number;
  remaining: number;
}

/**
 * One pass over every catalog image the local cache does not have yet.
 *
 * The sync's background prefetch covers new pages; this is for the rows
 * already in the catalog (a fresh install, a plugin update that wiped the
 * cache, or a target that has not been synced since). Runs from the console
 * as `await SDR.cacheImages()`.
 */
export async function cacheMissingImages(
  onProgress?: (progress: CacheProgress) => void
): Promise<{ cached: number; failed: number }> {
  let cached = 0;
  let failed = 0;
  for (;;) {
    let result:
      | {
          files?: Record<string, string>;
          errors?: Record<string, string>;
          remaining?: number;
        }
      | undefined;
    try {
      result = await runPluginOp({
        mode: "image",
        op: "image.ensure",
        payload: { missing: true, cache_mb: await cacheMb() },
      });
    } catch {
      break;
    }
    const files = Object.entries(result?.files ?? {});
    const errors = Object.keys(result?.errors ?? {});
    for (const [url, relPath] of files) {
      if (relPath && !locals.has(url)) locals.set(url, relPath);
    }
    cached += files.length;
    failed += errors.length;
    const progress: CacheProgress = {
      cached,
      failed,
      remaining: result?.remaining ?? 0,
    };
    onProgress?.(progress);
    if (!onProgress && typeof console !== "undefined") {
      console.info(
        "[SDR] images:",
        progress.cached,
        "cached,",
        progress.failed,
        "failed,",
        progress.remaining,
        "remaining"
      );
    }
    if (!files.length && !errors.length) break;
    if (progress.remaining <= 0) break;
  }
  return { cached, failed };
}

/**
 * Drops ledger rows whose files are gone and files nothing references —
 * a plugin update replaces the whole plugin directory, cache included.
 */
export function reconcileImages(): void {
  try {
    const last = Number(sessionStorage.getItem(RECONCILE_KEY) ?? 0);
    if (last && Date.now() - last < RECONCILE_EVERY_MS) return;
    sessionStorage.setItem(RECONCILE_KEY, String(Date.now()));
  } catch {
    // No sessionStorage: reconcile on every load, which is cheap enough.
  }
  runPluginOp({ mode: "image", op: "image.reconcile", payload: {} }).catch(
    () => undefined
  );
}
