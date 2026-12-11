/**
 * The stored scene rows: one flat row per scene, as the catalog keeps it.
 *
 * The box answers nested objects (performers wrapped in `as`, full image
 * lists); `catalog-scene` turns a row back into that shape for the card and
 * the dialog. The row carries everything the dialog shows — director,
 * production date, performer gender and URL site names included — so opening
 * a scene never needs a second box request.
 */

interface CatalogPerformerRef {
  id: string;
  name: string;
  image: string;
  gender: string;
  birth_date: string;
  country: string;
  /** The cached file, written by `image.ensure`; empty until then. */
  image_local?: string;
}

interface CatalogSceneUrl {
  url: string;
  site: string;
  /** The box's site icon; cached like any other image. */
  icon?: string;
  /** The box's site category and its display order. */
  category?: string;
  category_order?: number;
  /** The cached icon file, written by `image.ensure`. */
  icon_local?: string;
}

interface CatalogTagRef {
  id: string;
  name: string;
}

/**
 * What `catalog.scenes` returns for a card: the fields the card draws, with
 * the synopsis clipped and the dialog-only fields left out. Opening a scene
 * reads the full row through `catalog.scene`.
 */
interface CatalogListPerformer {
  id: string;
  name: string;
  image: string;
  /** Drawn as the card's gender icon and country flag. */
  gender?: string;
  birth_date?: string;
  country?: string;
  /** The cached file, written by `image.ensure`; empty until then. */
  image_local?: string;
}

/**
 * What a read learned about the library's ownership: whether the mirror
 * could be refreshed, its own words, and the entity's owned count.
 */
export interface OwnedStatus {
  ok: boolean;
  detail: string;
  ownedCount: number;
}

/** owned | ignored | wanted | none (doc/architecture.md §4). */
export type SceneState = "owned" | "ignored" | "wanted" | "none";

/**
 * The scene's images as the card and dialog read them: the library's own
 * screenshot first for an owned row, then the source stills.
 *
 * The source's first image is its cover — the same slot the library
 * screenshot (`local_cover`) fills — so an owned row would show two covers
 * back to back.
 */
export function sceneImages(row: {
  images?: string[];
  local_cover?: string;
}): Array<{ url: string }> {
  const local = row.local_cover?.trim();
  const source = (row.images ?? [])
    .slice(local ? 1 : 0)
    .map((url) => ({ url }));
  return local ? [{ url: local }, ...source] : source;
}

export interface CatalogListRow {
  /** The source this row came from. */
  endpoint: string;
  id: string;
  /** `<endpoint>:<id>`, the key `owned_keys` and `decisions` use. */
  key: string;
  state?: SceneState;
  code: string;
  title: string;
  release_date: string;
  duration: number;
  studio: {
    id: string;
    name: string;
    image?: string | null;
    image_local?: string;
  } | null;
  details: string;
  images: string[];
  tags: CatalogTagRef[];
  performers: CatalogListPerformer[];
  /** The cached cover file, written by `image.ensure`; empty until then. */
  cover_local?: string;
  /** The library's own screenshot, for a row the library owns. */
  local_cover?: string;
  /** Written by `shots.fetch`, read back so the dialog knows before opening. */
  shots_status?: string;
  /** Its place in the source's stored ranking, when the ranking holds it. */
  trend_rank?: number | null;
  /** The stored ranking's row count for that source. */
  trend_total?: number | null;
}

/**
 * The whole stored row, for the dialog's detail pass: the card's fields plus
 * the URL list (with its site icons) and the production fields.
 */
export interface CatalogSceneRow {
  endpoint: string;
  id: string;
  key: string;
  code: string;
  title: string;
  release_date: string;
  production_date: string;
  director: string;
  duration: number;
  studio: {
    id: string;
    name: string;
    image?: string | null;
    image_local?: string;
  } | null;
  details: string;
  images: string[];
  urls: CatalogSceneUrl[];
  tags: CatalogTagRef[];
  performers: CatalogPerformerRef[];
  /** The cached cover file, written by `image.ensure`; empty until then. */
  cover_local?: string;
  /** The library's own screenshot, for a row the library owns. */
  local_cover?: string;
  /** Written by `shots.fetch`, read back so the dialog knows before opening. */
  shots_status?: string;
}
