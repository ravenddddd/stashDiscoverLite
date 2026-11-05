/**
 * Finding a scene's screenshots on the DMM CDN.
 *
 * A stash-box scene carries only its cover; the gallery lives on DMM. The
 * content id comes from the r18.dev URL in `scene.urls` (some labels cannot be
 * derived from the code). Two paths exist:
 *
 * - json: one r18.dev request returns every shot URL (cheap, used on open);
 * - enumeration: probe `{id}jp-N.jpg` on the CDN and measure each image, which
 *   really downloads them — only the user's explicit "find screenshots" runs it.
 *
 * They are cached separately on purpose: a json result recorded as empty must
 * not stop the enumeration from running.
 */

export const DMM_MAX_IMAGES = 30;

const DMM_GALLERY_BASE = "https://awsimgsrc.dmm.com/dig/digital/video";
const R18_JSON_BASE = "https://r18.dev/videos/vod/movies/detail/-/combined";
const DMM_PROBE_BATCH = 6;
const DMM_CONFIRM_BATCH = 3;
// Enumerating downloads each image to measure it; 5s is already abnormal.
const DMM_IMG_TIMEOUT = 5_000;
// The automatic path only gives r18 three seconds before showing the cover.
const DMM_JSON_TIMEOUT = 3_000;

export interface DmmGalleryEntry {
  image_full?: string;
  image_thumb?: string;
}

export interface DmmCacheEntry {
  json: Promise<string[] | null> | null;
  enum: Promise<string[]> | null;
  enumDone: boolean;
  enumUrls: string[] | null;
}

const cache: Record<string, DmmCacheEntry> = {};

export function contentIdFromR18Url(
  url: string | null | undefined
): string | null {
  const match = String(url || "").match(
    /r18\.dev\/videos\/vod\/movies\/detail\/-\/id=([A-Za-z0-9]+)/
  );
  return match?.[1] ?? null;
}

export function deriveContentId(
  code: string | null | undefined
): string | null {
  if (!code) return null;
  const match = String(code)
    .trim()
    .match(/^([A-Za-z]{2,10})-(\d{2,6})$/);
  if (!match?.[1] || !match[2]) return null;
  return padDmmContentId(match[1] + match[2]);
}

/**
 * DMM content ids zero-pad the numeric part to five digits ("OFJE-614" →
 * "ofje00614"). r18.dev drops the padding, and an unpadded id makes every CDN
 * shot resolve to DMM's 90px "no image" placeholder.
 */
export function padDmmContentId(id: string | null | undefined): string {
  const match = String(id || "").match(/^([A-Za-z]+)(\d+)$/);
  return match?.[1] && match[2]
    ? match[1].toLowerCase() + match[2].padStart(5, "0")
    : String(id || "");
}

export function dmmGalleryUrl(contentId: string, n: number): string {
  return `${DMM_GALLERY_BASE}/${contentId}/${contentId}jp-${n}.jpg`;
}

/**
 * Rebuild a full-size shot from an r18 gallery entry.
 *
 * Entries point at `<host>/<dir>/<cid>(jp)?-<n>.jpg`; the real shot is always
 * `<cid>jp-<n>.jpg` beside it, while the id r18 was queried with may lack the
 * padding. Rebuilding keeps the host/path and carries the padding.
 */
export function dmmShotUrl(entry: DmmGalleryEntry | null | undefined): string {
  const url = String(entry?.image_full || entry?.image_thumb || "");
  const match = url.match(/^(.*\/)(.+?)(?:jp)?-(\d+)\.jpg(\?.*)?$/i);
  if (!match?.[1] || !match[2] || !match[3]) return "";
  return `${match[1]}${match[2]}jp-${match[3]}.jpg${match[4] || ""}`;
}

/** One r18.dev request for the whole gallery; null means "try enumerating". */
export async function fetchDmmGalleryJson(
  contentId: string
): Promise<string[] | null> {
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), DMM_JSON_TIMEOUT)
    : null;
  try {
    const response = await fetch(
      `${R18_JSON_BASE}=${contentId}/json`,
      controller ? { signal: controller.signal } : {}
    );
    if (!response.ok) return null;
    const data = (await response.json()) as { gallery?: DmmGalleryEntry[] };
    if (!Array.isArray(data?.gallery) || data.gallery.length === 0) return null;
    const urls: string[] = [];
    for (const entry of data.gallery) {
      const shot = dmmShotUrl(entry);
      if (shot) urls.push(shot);
    }
    return urls.length ? urls : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Load one candidate and check its real size. DMM answers missing numbers with
 * a 90px placeholder and HTTP 200, so dimensions are the only signal.
 */
export function probeDmmImage(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image();
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      image.src = "";
      resolve(false);
    }, DMM_IMG_TIMEOUT);
    image.onload = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(image.naturalWidth >= 300 && image.naturalHeight >= 200);
    };
    image.onerror = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(false);
    };
    image.src = url;
  });
}

/** Probe `{id}jp-N.jpg` in adaptive batches; stops at the first fully missing batch. */
export async function probeDmmByEnumeration(
  contentId: string,
  onImage?: (url: string) => void
): Promise<string[]> {
  const found: string[] = [];
  let n = 1;
  let batch = DMM_PROBE_BATCH;

  while (n <= DMM_MAX_IMAGES) {
    const numbers: number[] = [];
    for (let k = 0; k < batch && n + k <= DMM_MAX_IMAGES; k++)
      numbers.push(n + k);

    const results = await Promise.all(
      numbers.map(async (num) => ({
        num,
        ok: await probeDmmImage(dmmGalleryUrl(contentId, num)),
      }))
    );

    let anyOk = false;
    let anyMiss = false;
    for (const result of results) {
      if (result.ok) {
        anyOk = true;
        const url = dmmGalleryUrl(contentId, result.num);
        found.push(url);
        onImage?.(url);
      } else {
        anyMiss = true;
      }
    }
    if (!anyOk) break;
    batch = anyMiss ? DMM_CONFIRM_BATCH : DMM_PROBE_BATCH;
    n += numbers.length;
  }
  return found;
}

function cacheEntry(contentId: string): DmmCacheEntry {
  let entry = cache[contentId];
  if (!entry) {
    entry = { json: null, enum: null, enumDone: false, enumUrls: null };
    cache[contentId] = entry;
  }
  return entry;
}

export function dmmCacheEntry(contentId: string): DmmCacheEntry {
  return cacheEntry(contentId);
}

/** The automatic path: one request, no image downloads. */
export function dmmJsonUrls(contentId: string): Promise<string[] | null> {
  const entry = cacheEntry(contentId);
  if (!entry.json) entry.json = fetchDmmGalleryJson(contentId);
  return entry.json;
}

/** The explicit path: enumerate and size-check every candidate. */
export function dmmEnumerated(
  contentId: string,
  onImage?: (url: string) => void
): Promise<string[]> {
  const entry = cacheEntry(contentId);
  if (!entry.enum) {
    const padded = padDmmContentId(contentId);
    entry.enum = probeDmmByEnumeration(padded, onImage).then((found) => {
      entry.enumDone = true;
      entry.enumUrls = found;
      return found;
    });
  }
  return entry.enum;
}
