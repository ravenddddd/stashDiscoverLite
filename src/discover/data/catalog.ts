/**
 * Store rows in the shape the Discover page already draws.
 *
 * The page reads its data from the catalog now, so the flat list projection
 * (`catalog.films`, `ranks.films`) has to be restored to the nested box shape
 * the shared card and the filter pipeline were written against. Keeping the
 * mapping here means the panel and the datasets cannot drift apart.
 */
import type { CatalogFilm } from "@/api/catalog";
import type { CatalogListRow } from "@/data/catalog-rows";
import { type BoxItem, shapeBoxItem } from "./box";

/**
 * One list row as the box would have returned it.
 *
 * The list projection carries only what a card draws; the fields the modal
 * needs are read back through `catalog.scene`, exactly as the tab does.
 */
export function catalogRowToScene(
  row: CatalogListRow
): Record<string, unknown> {
  return {
    id: row.id,
    title: row.title,
    code: row.code,
    details: row.details,
    release_date: row.release_date,
    duration: row.duration ?? 0,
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
    urls: [],
  };
}

/** A store row in the page's item shape. */
export interface CatalogItem extends BoxItem<Record<string, unknown>> {
  state?: string;
  sources?: Array<{ endpoint: string; id: string }>;
  hasLocalPerformer?: boolean;
}

/** One list row as an item; the caller supplies its film state and sources. */
export function catalogSceneItem(
  source: { endpoint: string; name?: string; apiKey?: string },
  row: CatalogListRow,
  extra: {
    state?: string;
    sources?: Array<{ endpoint: string; id: string }>;
  } = {}
): CatalogItem {
  const item = shapeBoxItem(
    {
      endpoint: source.endpoint,
      name: source.name,
      host: "",
      apiKey: source.apiKey,
    },
    catalogRowToScene(row)
  ) as CatalogItem;
  if (extra.state) item.state = extra.state;
  if (extra.sources) item.sources = extra.sources;
  return item;
}

/** A grouped film in the page's item shape, with its state and sources. */
export function catalogFilmItem(
  source: { endpoint: string; name?: string; apiKey?: string },
  film: CatalogFilm
): CatalogItem {
  return catalogSceneItem(source, film.scene, {
    state: film.state,
    sources: film.sources,
  });
}
