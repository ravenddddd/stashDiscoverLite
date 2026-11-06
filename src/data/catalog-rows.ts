/**
 * A stash-box page reduced to the shape the catalog stores.
 *
 * The box returns nested objects, performers wrapped in `as`, and full image
 * lists; the catalog keeps one flat row per scene. The row carries everything
 * the modal shows — director, production date, performer gender and URL site
 * names included — so opening a scene never needs a second box request.
 */
import type { BoxScenePage } from "@/api/box-types";

export interface CatalogPerformerRef {
  id: string;
  name: string;
  image: string;
  gender: string;
  birth_date: string;
  country: string;
  /** The cached file, written by `image.ensure`; empty until then. */
  image_local?: string;
}

export interface CatalogSceneUrl {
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

export interface CatalogTagRef {
  id: string;
  name: string;
}

/**
 * What `catalog.query` returns for a card: the fields the card draws, with the
 * synopsis clipped and the modal-only fields left out. Opening a scene reads
 * the full row through `catalog.scene`; sending every URL and tag with every
 * card was most of the response size and none of the screen.
 */
export interface CatalogListPerformer {
  id: string;
  name: string;
  image: string;
  /** The cached file, written by `image.ensure`; empty until then. */
  image_local?: string;
}

export interface CatalogListRow {
  id: string;
  code: string;
  title: string;
  release_date: string;
  duration: number;
  studio: { id: string; name: string } | null;
  details: string;
  images: string[];
  tags: CatalogTagRef[];
  performers: CatalogListPerformer[];
  /** The cached cover file, written by `image.ensure`; empty until then. */
  cover_local?: string;
  /** Written by `shots.fetch`, read back so the modal knows before opening. */
  shots_status?: string;
}

export interface CatalogSceneRow {
  id: string;
  code: string;
  title: string;
  release_date: string;
  production_date: string;
  director: string;
  duration: number;
  studio: { id: string; name: string } | null;
  details: string;
  images: string[];
  urls: CatalogSceneUrl[];
  tags: CatalogTagRef[];
  performers: CatalogPerformerRef[];
  /** The cached cover file, written by `image.ensure`; empty until then. */
  cover_local?: string;
  /** Written by `shots.fetch`, read back so the modal knows before opening. */
  shots_status?: string;
}

export function toCatalogRows(
  page: BoxScenePage | null | undefined
): CatalogSceneRow[] {
  return (page?.scenes ?? []).map((scene) => {
    const performers: CatalogPerformerRef[] = [];
    for (const entry of scene.performers ?? []) {
      const performer = entry?.performer;
      if (!performer?.id) continue;
      performers.push({
        id: String(performer.id),
        name: performer.name ?? "",
        image: performer.images?.[0]?.url ?? "",
        gender: performer.gender ?? "",
        birth_date: performer.birth_date ?? "",
        country: performer.country ?? "",
      });
    }

    return {
      id: String(scene.id ?? ""),
      code: scene.code ?? "",
      title: scene.title ?? "",
      release_date: scene.release_date ?? "",
      production_date: scene.production_date ?? "",
      director: scene.director ?? "",
      duration: scene.duration ?? 0,
      studio: scene.studio
        ? { id: String(scene.studio.id ?? ""), name: scene.studio.name ?? "" }
        : null,
      details: scene.details ?? "",
      // The box's list is a cover plus community uploads; only the cover is
      // kept (the modal's gallery is the r18 shots).
      images: (scene.images ?? [])
        .map((image) => image?.url ?? "")
        .filter(Boolean)
        .slice(0, 1),
      urls: (scene.urls ?? [])
        .filter((url) => Boolean(url?.url))
        .map((url) => ({
          url: url.url,
          site: url.site?.name ?? "",
          icon: url.site?.icon ?? "",
          category: url.site?.category?.name ?? "",
          category_order: url.site?.category?.sort_order ?? 0,
        })),
      tags: (scene.tags ?? [])
        .map((tag) => ({
          id: String(tag?.id ?? ""),
          name: tag?.name ?? "",
        }))
        .filter((tag) => Boolean(tag.id || tag.name)),
      performers,
    };
  });
}
