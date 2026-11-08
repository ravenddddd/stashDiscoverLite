/**
 * Store rows in the shape the Discover page already draws.
 *
 * The page reads its data from the catalog now, so the flat list projection
 * has to be restored to the nested box shape the shared card and the filter
 * pipeline were written against. Keeping the mapping here means the panel and
 * the datasets cannot drift apart.
 */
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
  /** The decision key, for the ignore button. */
  key?: string;
  hasLocalPerformer?: boolean;
}

/** One list row as an item. */
export function catalogSceneItem(
  source: { endpoint: string; name?: string; apiKey?: string },
  row: CatalogListRow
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
  if (row.state) item.state = row.state;
  if (row.key) item.key = row.key;
  return item;
}
