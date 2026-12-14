/**
 * The identity of one image to cache.
 *
 * The URL is what the page shows; the target names the stored row the server
 * may read it from. Data-layer converters build these while shaping rows;
 * `lib/image-cache` owns the queue that drains them.
 */
import type { ImageTarget } from "@/api/media";

export interface ImageRef {
  /** The row's URL: the local map's key and the queue's dedupe key. */
  url: string;
  /** The stored row the server resolves it from; never a URL. */
  target: ImageTarget;
}

/**
 * One queued image, from a row the backend can resolve.
 *
 * An empty URL or id is not queued. A URL that is not remote is still
 * returned — the prefetch skips it — so callers need no `http` check.
 */
export function imageRef(
  kind: ImageTarget["kind"],
  endpoint: string | null | undefined,
  id: string | null | undefined,
  url: string | null | undefined
): ImageRef | null {
  const clean = url?.trim();
  if (!clean || !endpoint || !id) return null;
  const target: ImageTarget = { kind, endpoint, id };
  if (kind === "image" || kind === "icon") target.url = clean;
  return { url: clean, target };
}
