/**
 * A catalog row as the card and the dialog read it.
 *
 * These two conversions belong to the data layer: the tab's stream, the
 * Discover datasets and the scene dialog all turn a stored row into the same
 * shape, and the dialog must not import the tab to do it (the architecture rules
 * name that edge as a cycle).
 */
import type { BoxScene } from "@/api/box-types";
import { noteImage } from "@/lib/image-cache";
import type { CatalogListRow, CatalogSceneRow } from "@/data/catalog-rows";

/** One box performer as the card's nested shape; `detail` adds its page fields. */
function performerToScene(
  performer:
    | CatalogListRow["performers"][number]
    | CatalogSceneRow["performers"][number],
  detail: boolean
): BoxScene["performers"][number] {
  const extra =
    detail && "gender" in performer
      ? {
          gender: performer.gender,
          birth_date: performer.birth_date,
          country: performer.country,
        }
      : {};
  return {
    as: "",
    performer: {
      id: performer.id,
      name: performer.name,
      ...extra,
      images: performer.image ? [{ url: performer.image }] : [],
    },
  };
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
    performers: (row.performers ?? []).map((performer) =>
      performerToScene(performer, false)
    ),
    tags: (row.tags ?? []).map((tag) => ({ id: tag.id, name: tag.name })),
    images: (row.images ?? []).map((url) => ({ url })),
  };
}

/**
 * The full row `catalog.scene` returns, for the dialog's detail pass.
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
    performers: (row.performers ?? []).map((performer) =>
      performerToScene(performer, true)
    ),
  };
}
