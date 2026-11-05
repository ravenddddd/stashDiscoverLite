/**
 * A stash-box page reduced to the shape the catalog stores.
 *
 * The box returns nested objects, performers wrapped in `as`, and full image
 * lists; the catalog keeps one flat row per scene plus the minimum needed to
 * show co-performers and a studio. Detail fields (director, production date,
 * performer gender) are not here — they are fetched when a scene is opened and
 * written back to `scene_details` separately.
 */
import type { BoxScenePage } from "../api/box-types";

export interface CatalogPerformerRef {
  id: string;
  name: string;
  image: string;
}

export interface CatalogTagRef {
  id: string;
  name: string;
}

export interface CatalogSceneRow {
  id: string;
  code: string;
  title: string;
  release_date: string;
  duration: number;
  studio: { id: string; name: string } | null;
  details: string;
  images: string[];
  urls: string[];
  tags: CatalogTagRef[];
  performers: CatalogPerformerRef[];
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
      });
    }

    return {
      id: String(scene.id ?? ""),
      code: scene.code ?? "",
      title: scene.title ?? "",
      release_date: scene.release_date ?? "",
      duration: scene.duration ?? 0,
      studio: scene.studio
        ? { id: String(scene.studio.id ?? ""), name: scene.studio.name ?? "" }
        : null,
      details: scene.details ?? "",
      images: (scene.images ?? [])
        .map((image) => image?.url ?? "")
        .filter(Boolean),
      urls: (scene.urls ?? []).map((url) => url?.url ?? "").filter(Boolean),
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
