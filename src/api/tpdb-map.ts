import { asArr } from "../lib/format";

/**
 * Mapping ThePornDB's REST responses into the same shape a stash-box GraphQL
 * scene arrives in.
 *
 * TPDB's list endpoints are REST, not GraphQL, and its objects are shaped
 * differently: `site` not `studio`, `sku`/`external_id` not `code`, performers
 * nested under a `parent` record, and images as objects rather than strings.
 * These functions are the only place those differences are known; the rest of
 * the plugin sees box scenes.
 *
 * Pure on purpose: the network layer passes it JSON, it returns data or null.
 */

export interface BoxSceneImage {
  url: string;
}

export interface BoxSceneUrl {
  url: string;
  site: { name: string };
}

export interface BoxScene {
  id: string;
  title: string;
  code: string;
  details: string;
  release_date: string;
  duration: number;
  urls: BoxSceneUrl[];
  studio: { id: string; name: string } | null;
  performers: Array<{
    as: string;
    performer: { id: string; name: string; images: BoxSceneImage[] };
  }>;
  tags: Array<{ id: string; name: string }>;
  images: BoxSceneImage[];
}

export interface TpdbSceneResult {
  count: number;
  scenes: BoxScene[];
  hasMore: boolean;
}

export type TpdbKind = "performer" | "studio";

function stringOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  return String(value);
}

function objectOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * TPDB's `background`/`background_back` are objects (`{full, large, ...}`), so
 * passing one straight into an image list yields `[object Object]`.
 */
export function tpdbImgUrl(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  const image = objectOf(value);
  return stringOf(
    image.full || image.large || image.medium || image.small || ""
  );
}

/**
 * One REST scene, in the box-scene shape.
 *
 * The image order is the cover fallback order: TPDB's own CDN first, then
 * `poster`, then the external hot-links. In practice half of the external
 * domains fail to download, while TPDB's own CDN was reliable across every
 * sample that was measured.
 */
export function tpdbScene(raw: unknown): BoxScene | null {
  if (!raw) return null;
  const scene = objectOf(raw);
  const site = objectOf(scene.site);

  const images: BoxSceneImage[] = [];
  for (const candidate of [
    tpdbImgUrl(scene.background),
    stringOf(scene.poster),
    stringOf(scene.image),
    tpdbImgUrl(scene.background_back),
    stringOf(scene.back_image),
    stringOf(scene.poster_image),
  ]) {
    if (candidate && !images.some((image) => image.url === candidate)) {
      images.push({ url: candidate });
    }
  }

  const siteName = stringOf(site.name);
  const urls: BoxSceneUrl[] = [];
  if (scene.url) {
    urls.push({ url: stringOf(scene.url), site: { name: siteName } });
  }
  for (const link of asArr<unknown>(scene.links)) {
    const url = typeof link === "string" ? link : stringOf(objectOf(link).url);
    if (url && !urls.some((item) => item.url === url)) {
      urls.push({ url, site: { name: siteName } });
    }
  }

  return {
    id: stringOf(scene.id),
    title: stringOf(scene.title),
    code: stringOf(scene.sku) || stringOf(scene.external_id),
    details: stringOf(scene.description),
    release_date: stringOf(scene.date),
    duration: Number(scene.duration) || 0,
    urls,
    studio:
      scene.site && Object.keys(site).length > 0
        ? {
            id: stringOf(site.uuid) || stringOf(site.id),
            name: siteName,
          }
        : null,
    performers: asArr<unknown>(scene.performers).map((entry) => {
      const performer = objectOf(entry);
      // A scene's performer is the *site-level* record; the box performer id is
      // the site-independent parent id.
      const parent = objectOf(performer.parent);
      const image =
        stringOf(performer.image) ||
        stringOf(performer.thumbnail) ||
        stringOf(performer.face) ||
        stringOf(parent.image) ||
        stringOf(parent.thumbnail) ||
        stringOf(parent.face);
      return {
        as: stringOf(performer.name) || stringOf(parent.name),
        performer: {
          id: stringOf(parent.id) || stringOf(performer.id),
          name: stringOf(performer.name) || stringOf(parent.name),
          images: image ? [{ url: image }] : [],
        },
      };
    }),
    tags: asArr<unknown>(scene.tags).map((entry) => {
      const tag = objectOf(entry);
      return {
        id: stringOf(tag.uuid) || stringOf(tag.id),
        name: stringOf(tag.name),
      };
    }),
    images,
  };
}

/** A REST list response as a result: rows, total and whether there is more. */
export function tpdbResult(json: unknown, reverse: boolean): TpdbSceneResult {
  const source = objectOf(json);
  const scenes = asArr<unknown>(source.data)
    .map(tpdbScene)
    .filter((scene): scene is BoxScene => scene !== null);
  if (reverse) scenes.reverse();

  const meta = objectOf(source.meta);
  return {
    count: Number(meta.total) || scenes.length,
    scenes,
    hasMore: (Number(meta.current_page) || 1) < (Number(meta.last_page) || 1),
  };
}

/**
 * Puts a scene back under the studio it was queried for.
 *
 * A parent site returns its sub-sites' scenes, and each scene's own `site` is
 * that sub-site. Grouping by it would split one studio's results into hundreds
 * of studios and blow every per-studio cap.
 */
export function tpdbStampStudio<T extends { scenes: BoxScene[] }>(
  result: T | null,
  uuid: string
): T | null {
  if (!result || !uuid) return result;
  for (const scene of result.scenes) {
    if (scene.studio) scene.studio.id = uuid;
  }
  return result;
}

/** The only correct studio path: single-valued `site_id` plus the hierarchy. */
export function tpdbSitePath(
  intId: number,
  perPage: number,
  page: number,
  since?: string
): string {
  let query =
    `/scenes?site_id=${intId}&site_operation=Site%2FParent` +
    `&per_page=${perPage}&page=${page}&orderBy=recently_released`;
  if (since) {
    query += `&date=${encodeURIComponent(since)}&date_operation=%3E`;
  }
  return query;
}

/**
 * The batch path: one deepObject key per id, values ignored, keys OR-ed.
 *
 * `date` and `orderBy` work together; studios do not take this path because
 * `site_operation` accepts only a single value.
 */
export function tpdbBatchPath(
  kind: TpdbKind,
  intIds: number[],
  perPage: number,
  page: number,
  since?: string
): string {
  const key = kind === "studio" ? "sites" : "performers";
  let query =
    `/scenes?${intIds.map((id) => `${key}[${id}]=x`).join("&")}` +
    `&per_page=${perPage}&page=${page}&orderBy=recently_released`;
  if (since) {
    query += `&date=${encodeURIComponent(since)}&date_operation=%3E`;
  }
  return query;
}

/** Performers: one batch URL; studios: one URL each. */
export function tpdbPagePaths(
  kind: TpdbKind,
  intIds: number[],
  perPage: number,
  page: number,
  since?: string
): string[] {
  if (kind === "studio") {
    return intIds.map((id) => tpdbSitePath(id, perPage, page, since));
  }
  return [tpdbBatchPath(kind, intIds, perPage, page, since)];
}

/** The ids in a box query filter: an array, one string, or nothing. */
export function filterIds(filter: unknown): string[] {
  const value = objectOf(filter).value;
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  if (typeof value === "string" && value) return [value];
  return [];
}
