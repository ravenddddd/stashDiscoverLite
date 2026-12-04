/**
 * One entity's works, read one page at a time.
 *
 * The same page shape answers three surfaces with different policies: the
 * injected tab walks the source (`catalog.stream`, filling `stream_state` as
 * it goes), the Discover entity pages read the stored catalog only (a
 * browse page that must stay fast), and the co-stars tab reads the scenes
 * shared with followed performers. The view layer takes this shape, so the
 * pager, the counts and the cards cannot differ between them.
 */
import { catalogScenes, catalogStream } from "@/api/catalog";
import { performerScenes } from "@/api/performers";
import type { BoxScene } from "@/api/box-types";
import type { StashBox } from "@/data/source-rows";
import type { CatalogListRow, SceneState } from "@/data/catalog-rows";
import { catalogRowToScene } from "@/data/catalog-scene";

/** One box scene, the source it came from, and the images the card shows. */
export interface EntityWorkItem {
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
  /** The stored ranking's place, when the scene is on it. */
  trendRank?: number | null;
  /** The stored ranking's row count for that source. */
  trendTotal?: number | null;
}

/** One page of an entity's works. */
export interface EntityWorksPage {
  items: EntityWorkItem[];
  /** The rows in this slice after the catalog's own filters. */
  count: number;
  /** The source's count for this entity (all pages), when it answered one. */
  total: number;
  /** Rows the stored pages hold. */
  stored: number;
  /** How far the on-demand entity walk can reach, in rows. */
  reach: number | null;
  /** Source pages stored so far, and whether they cover the list. */
  pages: number;
  complete: boolean;
  /** Rows stored for the entity, no filter — what "complete" is judged by. */
  rows: number;
  /** The head was re-read on this call: the refresh interval ran out. */
  refreshed: boolean;
  /** The source itself answered "no more rows" — a filter-empty page is not one. */
  ended: boolean;
  fetchedAt: number;
  /** Whether the ownership mirror could be read on this pass, and its count. */
  owned: { ok: boolean; detail: string; ownedCount: number } | null;
}

/** The stream name for one entity's filmography (all its ids, sorted). */
export function entityStream(
  entityType: "performer" | "studio" | "tag",
  stashIds: readonly string[]
): string {
  const ids = [
    ...new Set(stashIds.map((id) => String(id ?? "").trim()).filter(Boolean)),
  ].sort();
  return `entity:${entityType}:${ids.join(",")}`;
}

function rowToItem(row: CatalogListRow, box: StashBox): EntityWorkItem {
  return {
    box: box,
    boxName: box.name || box.endpoint,
    endpoint: box.endpoint,
    scene: catalogRowToScene(row),
    images: (row.images ?? []).map((url) => ({ url, type: "image" })),
    shotsStatus: row.shots_status ?? "",
    state: row.state ?? "none",
    key: row.key,
    trendRank: typeof row.trend_rank === "number" ? row.trend_rank : null,
    trendTotal: typeof row.trend_total === "number" ? row.trend_total : null,
  };
}

/** The window and the rows every entity page read shares. */
export interface EntityWorksInput {
  box: StashBox;
  entityType: "performer" | "studio" | "tag";
  /** Every source id this entity is known by on the box. */
  stashIds: string[];
  offset: number;
  limit: number;
  /** The stored-rows order (config/sort). */
  sort?: string;
  direction?: "asc" | "desc";
  seed?: number;
  /** The stored-rows search (config/search). */
  q?: string;
  /** The filter dialog's criteria; asking for one makes the read cached. */
  criteria?: Record<string, unknown>;
  /** The subscription window's cutoff, for the recent tab. */
  since?: string;
  /** The first paint: answer from the stored rows only, no source walk. */
  quick?: boolean;
  /** Include rows the library already owns (the library criterion's halves). */
  includeOwned?: boolean;
}

/** The ids filter `catalog.scenes` takes for one entity kind. */
function idFilter(
  entityType: EntityWorksInput["entityType"],
  stashIds: readonly string[]
): Record<string, string[]> {
  const ids = [
    ...new Set(stashIds.map((id) => String(id ?? "").trim()).filter(Boolean)),
  ];
  if (entityType === "studio") return { studio_ids: ids };
  if (entityType === "tag") return { tag_ids: ids };
  return { performer_ids: ids };
}

/** The tab's read: the source's filmography, walked and stored on demand. */
export async function loadEntityWorksPage(
  input: EntityWorksInput
): Promise<EntityWorksPage> {
  const result = await catalogStream({
    endpoint: input.box.endpoint,
    stream: entityStream(input.entityType, input.stashIds),
    offset: input.offset,
    limit: input.limit,
    missingOnly: input.includeOwned !== true,
    includeOwned: input.includeOwned === true,
    sort: input.sort,
    direction: input.direction,
    seed: input.seed,
    q: input.q,
    criteria: input.criteria,
    quick: input.quick === true,
    ownedEntity: { kind: input.entityType, boxIds: input.stashIds },
  });
  return pageFromStream(result, input.box);
}

function pageFromStream(
  result: Awaited<ReturnType<typeof catalogStream>> | undefined,
  box: StashBox
): EntityWorksPage {
  const rows = Array.isArray(result?.scenes) ? result.scenes : [];
  const items = rows.map((row) => rowToItem(row, box));
  return {
    items,
    count: typeof result?.count === "number" ? result.count : items.length,
    total: typeof result?.total === "number" ? result.total : 0,
    stored: typeof result?.stored === "number" ? result.stored : 0,
    reach: typeof result?.reach === "number" ? result.reach : null,
    pages: result?.pages ?? 0,
    complete: result?.complete === true,
    rows: typeof result?.rows === "number" ? result.rows : 0,
    refreshed: result?.refreshed === true,
    ended: result?.ended === true,
    fetchedAt: result?.fetched_at ?? 0,
    owned: result?.owned
      ? {
          ok: result.owned.refreshed === true,
          detail: String(result.owned.detail ?? ""),
          ownedCount: Number(result.owned.owned_count) || 0,
        }
      : null,
  };
}

/** A stored-rows page: the Discover entity pages' read, no source walk. */
export async function loadStoredWorksPage(
  input: EntityWorksInput
): Promise<EntityWorksPage> {
  const result = await catalogScenes({
    endpoint: input.box.endpoint,
    ...idFilter(input.entityType, input.stashIds),
    since: input.since,
    missingOnly: input.includeOwned !== true,
    includeOwned: input.includeOwned === true,
    sort: input.sort,
    direction: input.direction,
    seed: input.seed,
    q: input.q,
    criteria: input.criteria,
    offset: input.offset,
    limit: input.limit,
  });
  const count = typeof result?.count === "number" ? result.count : 0;
  return {
    items: (result?.scenes ?? []).map((row) => rowToItem(row, input.box)),
    count,
    total: count,
    stored: count,
    reach: count,
    pages: 0,
    complete: true,
    rows: count,
    refreshed: false,
    ended: false,
    fetchedAt: 0,
    owned: null,
  };
}

/** The co-stars tab: the performer's missing scenes shared with the followed. */
export async function loadCoStarsPage(
  input: EntityWorksInput
): Promise<EntityWorksPage> {
  const performerId = String(input.stashIds[0] ?? "");
  const result = await performerScenes({
    endpoint: input.box.endpoint,
    performerId,
    q: input.q,
    criteria: input.criteria,
    sort: input.sort,
    direction: input.direction,
    seed: input.seed,
    offset: input.offset,
    limit: input.limit,
  });
  const count = typeof result?.count === "number" ? result.count : 0;
  return {
    items: (result?.scenes ?? []).map((row) => rowToItem(row, input.box)),
    count,
    total: count,
    stored: count,
    reach: count,
    pages: 0,
    complete: true,
    rows: count,
    refreshed: false,
    ended: false,
    fetchedAt: 0,
    owned: null,
  };
}
