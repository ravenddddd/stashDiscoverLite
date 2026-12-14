/**
 * Store rows in the shape the Discover page already draws.
 *
 * The page reads its data from the catalog now, so the flat list projection
 * has to be restored to the nested box shape the shared card and the filter
 * pipeline were written against. Keeping the mapping here means the panel and
 * the datasets cannot drift apart.
 */
import { type CatalogListRow, sceneImages } from "@/data/catalog-rows";
import { type BoxItem, shapeBoxItem } from "./box";
import { noteImage, prefetchImages } from "@/lib/image-cache";
import { imageRef } from "@/data/image-ref";

/**
 * One list row as the box would have returned it.
 *
 * The list projection carries only what a card draws; the fields the dialog
 * needs are read back through `catalog.scene`, exactly as the tab does.
 */
export function catalogRowToScene(
  row: CatalogListRow
): Record<string, unknown> {
  // The catalog read says which file already backs the cover; without this
  // the card asks the source CDN even when the file is on disk.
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
        image: performer.image,
        // The co-star grouping reads these; the card draws the gender icon
        // and the country flag from them.
        gender: performer.gender,
        birth_date: performer.birth_date,
        country: performer.country,
        images: performer.image ? [{ url: performer.image }] : [],
      },
    })),
    tags: (row.tags ?? []).map((tag) => ({ id: tag.id, name: tag.name })),
    images: sceneImages(row),
    urls: [],
  };
}

/** A store row in the page's item shape. */
export interface CatalogItem extends BoxItem<Record<string, unknown>> {
  state?: string;
  /** The decision key, for the ignore button. */
  key?: string;
  hasLocalPerformer?: boolean;
  /** The stored ranking's place, when the scene is on it. */
  trendRank?: number | null;
  /** The stored ranking's row count for that source. */
  trendTotal?: number | null;
}

/** One list row as an item. */
export function catalogSceneItem(
  source: { endpoint: string; name?: string },
  row: CatalogListRow
): CatalogItem {
  const item = shapeBoxItem(
    {
      endpoint: source.endpoint,
      name: source.name,
      host: "",
    },
    catalogRowToScene(row)
  ) as CatalogItem;
  if (row.state) item.state = row.state;
  if (row.key) item.key = row.key;
  if (typeof row.trend_rank === "number") item.trendRank = row.trend_rank;
  if (typeof row.trend_total === "number") item.trendTotal = row.trend_total;
  // First sighting of a card: have the server download its cover — the
  // library's own screenshot when it answers, in which case there is nothing
  // remote to fetch.
  prefetchImages([
    imageRef("cover", row.endpoint, row.id, sceneImages(row)[0]?.url),
  ]);
  return item;
}
