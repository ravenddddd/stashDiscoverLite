/**
 * The performer/studio tab, read from the local catalog.
 *
 * This is the point of the shadow catalog: opening a tab no longer means one
 * box request per source. The catalog already holds everything the source can
 * offer for this entity; `missing_only` filters it against the library
 * snapshot, and the rows are mapped back to the `BoxScene` shape the existing
 * card and modal were written against.
 *
 * The first page is deliberately capped (`limit`): a catalog read is a local
 * query, but a hundred-thousand-row filmography would still be a poor first
 * paint. The card's duration and co-performers are stored, so nothing has to be
 * fetched until the modal asks for detail.
 */
import { catalogFilms } from "@/api/catalog";
import type { BoxScene } from "@/api/box-types";
import { noteImage } from "@/lib/image-cache";
import type { StashBox } from "@/config/boxes";
import type { CatalogListRow, CatalogSceneRow } from "@/data/catalog-rows";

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
  /** owned | wanted | ignored | none, from the store's own state (v13). */
  state?: string;
  /** Every source this film appears on; the item itself is the first one. */
  sources?: Array<{ endpoint: string; id: string }>;
}

export type CatalogTabItem = MissingSceneItem;

export interface CatalogTabResult {
  items: CatalogTabItem[];
  /** Rows across every source, before the per-source limit. */
  count: number;
  perBox: Record<string, number>;
}

export function catalogRowToScene(row: CatalogListRow): BoxScene {
  // Seed the local-image map: the server already knows which file backs the
  // cover and each performer photo, so the first paint needs no op.
  noteImage(row.images?.[0], row.cover_local);
  for (const performer of row.performers ?? []) {
    noteImage(performer.image, performer.image_local);
  }
  return {
    id: row.id,
    title: row.title,
    code: row.code,
    details: row.details,
    release_date: row.release_date,
    duration: row.duration ?? 0,
    urls: [],
    studio: row.studio?.id
      ? { id: row.studio.id, name: row.studio.name }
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

export async function loadCatalogTab(input: {
  entityType: "performer" | "studio";
  boxes: readonly StashBox[];
  boxStashIds: Record<string, string>;
  limit?: number;
}): Promise<CatalogTabResult> {
  const limit = input.limit ?? 1000;
  const items: CatalogTabItem[] = [];
  const perBox: Record<string, number> = {};
  let count = 0;

  for (const box of input.boxes) {
    const stashId = input.boxStashIds[box.endpoint];
    if (!stashId) continue;

    // Films, not rows: a release carried by several sources is one entry with
    // its sources attached, and the store's state travels with it.
    const result = await catalogFilms({
      endpoint: box.endpoint,
      ...(input.entityType === "studio"
        ? { studio: stashId }
        : { performer: stashId }),
      missingOnly: true,
      limit,
    });

    const films = Array.isArray(result?.films) ? result.films : [];
    const boxCount =
      typeof result?.count === "number" ? result.count : films.length;
    perBox[box.endpoint] = boxCount;
    count += boxCount;
    for (const film of films) {
      const row = film.scene;
      items.push({
        box,
        boxName: box.name || box.endpoint,
        endpoint: box.endpoint,
        scene: catalogRowToScene(row),
        images: (row.images ?? []).map((url) => ({ url, type: "image" })),
        shotsStatus: row.shots_status ?? "",
        state: film.state,
        sources: film.sources,
      });
    }
  }

  return { items, count, perBox };
}
