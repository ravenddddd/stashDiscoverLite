/**
 * The performer/studio tab, read from the local catalog through one stream.
 *
 * Opening the tab says two things: how many scenes the source lists for this
 * entity, and how many the library already owns. The difference is the pager's
 * count; the rows themselves are fetched on demand, one source page at a time,
 * and stored (`stream_state`) so paging back is a local read.
 */
import { catalogStream } from "@/api/catalog";
import type { BoxScene } from "@/api/box-types";
import { noteImage } from "@/lib/image-cache";
import type { StashBox } from "@/config/boxes";
import { type SceneStateFilter, sceneStateQuery } from "@/config/scene-state";
import type {
  CatalogListRow,
  CatalogSceneRow,
  SceneState,
} from "@/data/catalog-rows";

/** One box scene, the source it came from, and the images the card shows. */
export interface MissingSceneItem {
  box: StashBox;
  /** Brand label, e.g. "StashDB" — not the endpoint. */
  boxName: string;
  endpoint: string;
  scene: BoxScene;
  images: Array<{ url: string; type: string }>;
  /** The cached r18 shot verdict, so the modal's badge is instant. */
  shotsStatus?: string;
  /** owned | wanted | ignored | none, from the store. */
  state?: SceneState;
  /** `<endpoint>:<id>`, the decision key. */
  key?: string;
}

export type CatalogTabItem = MissingSceneItem;

export interface CatalogTabPage {
  items: CatalogTabItem[];
  /** The rows in this slice after the catalog's own filters. */
  count: number;
  /** The source's count for this entity (all pages). */
  total: number;
  /** Of those, the ones already released. */
  releasedTotal: number | null;
  /** Rows the stored pages hold. */
  stored: number;
  /** Source pages stored so far, and whether they cover the list. */
  pages: number;
  complete: boolean;
  /** Rows stored for the entity, no filter — what "complete" is judged by. */
  rows: number;
  /** The head was re-read on this call: the 12-hour clock ran out. */
  refreshed: boolean;
  /** The source itself answered "no more rows" — a filter-empty page is not one. */
  ended: boolean;
  fetchedAt: number;
}

export function catalogRowToScene(row: CatalogListRow): BoxScene {
  // Seed the local-image map: the server already knows which file backs the
  // cover and each performer photo, so the first paint needs no op.
  noteImage(row.images?.[0], row.cover_local);
  for (const performer of row.performers ?? []) {
    noteImage(performer.image, performer.image_local);
  }
  if (row.studio) noteImage(row.studio.image, row.studio.image_local);
  return {
    id: row.id,
    title: row.title,
    code: row.code,
    details: row.details,
    release_date: row.release_date,
    duration: row.duration ?? 0,
    urls: [],
    studio: row.studio?.id
      ? {
          id: row.studio.id,
          name: row.studio.name,
          image: row.studio.image ?? "",
          image_local: row.studio.image_local ?? "",
        }
      : null,
    performers: (row.performers ?? []).map((performer) => ({
      as: "",
      performer: {
        id: performer.id,
        name: performer.name,
        images: performer.image ? [{ url: performer.image }] : [],
      },
    })),
    tags: (row.tags ?? []).map((tag) => ({ id: tag.id, name: tag.name })),
    images: (row.images ?? []).map((url) => ({ url })),
  };
}

/**
 * The full row `catalog.scene` returns, for the modal's detail pass.
 *
 * It is the same card mapping plus the fields the list projection leaves out:
 * the URL list (with its site icons) and the production fields.
 */
export function catalogDetailToScene(row: CatalogSceneRow): BoxScene {
  const scene = catalogRowToScene(row);
  for (const url of row.urls ?? []) {
    noteImage(url.icon, url.icon_local);
  }
  return {
    ...scene,
    production_date: row.production_date,
    director: row.director,
    urls: (row.urls ?? []).map((url) => ({
      url: url.url,
      site: {
        name: url.site,
        icon: url.icon ?? "",
        category: url.category
          ? {
              name: url.category,
              sort_order: url.category_order ?? 0,
            }
          : null,
        icon_local: url.icon_local ?? "",
      },
    })),
    performers: (row.performers ?? []).map((performer) => ({
      as: "",
      performer: {
        id: performer.id,
        name: performer.name,
        gender: performer.gender,
        birth_date: performer.birth_date,
        country: performer.country,
        images: performer.image ? [{ url: performer.image }] : [],
      },
    })),
  };
}

/** The stream name for one entity's filmography. */
export function entityStream(
  entityType: "performer" | "studio" | "tag",
  stashId: string
): string {
  return `entity:${entityType}:${stashId}`;
}

export async function loadCatalogTabPage(input: {
  box: StashBox;
  entityType: "performer" | "studio" | "tag";
  stashId: string;
  offset: number;
  limit: number;
  /** The tri-state filter: normal, wanted or ignored. */
  sceneState: SceneStateFilter;
  /** The toolbar toggle: false includes scenes that are not out yet. */
  releasedOnly: boolean;
  /** Cache-only: the server answers from the store, no source walk. */
  cacheOnly: boolean;
  /** The stored-rows order (config/sort); only read when `cacheOnly`. */
  sort?: string;
  direction?: "asc" | "desc";
  seed?: number;
  /** The stored-rows search (config/search); only read when `cacheOnly`. */
  q?: string;
  /** The filter dialog's criteria; asking for one makes the read cached. */
  criteria?: Record<string, unknown>;
}): Promise<CatalogTabPage> {
  const result = await catalogStream({
    endpoint: input.box.endpoint,
    stream: entityStream(input.entityType, input.stashId),
    offset: input.offset,
    limit: input.limit,
    missingOnly: true,
    ...sceneStateQuery(input.sceneState),
    includeUpcoming: !input.releasedOnly,
    cachedOnly: input.cacheOnly,
    sort: input.sort,
    direction: input.direction,
    seed: input.seed,
    q: input.q,
    criteria: input.criteria,
  });
  const rows = Array.isArray(result?.scenes) ? result.scenes : [];
  const items: CatalogTabItem[] = rows.map((row) => ({
    box: input.box,
    boxName: input.box.name || input.box.endpoint,
    endpoint: input.box.endpoint,
    scene: catalogRowToScene(row),
    images: (row.images ?? []).map((url) => ({ url, type: "image" })),
    shotsStatus: row.shots_status ?? "",
    state: row.state ?? "none",
    key: row.key,
  }));
  return {
    items,
    count: typeof result?.count === "number" ? result.count : items.length,
    total: typeof result?.total === "number" ? result.total : 0,
    releasedTotal:
      typeof result?.released_total === "number" ? result.released_total : null,
    stored: typeof result?.stored === "number" ? result.stored : 0,
    pages: result?.pages ?? 0,
    complete: result?.complete === true,
    rows: typeof result?.rows === "number" ? result.rows : 0,
    refreshed: result?.refreshed === true,
    ended: result?.ended === true,
    fetchedAt: result?.fetched_at ?? 0,
  };
}
