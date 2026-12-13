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
import {
  catalogScenes,
  catalogStream,
  type CatalogWindow,
} from "@/api/catalog";
import { performerScenes } from "@/api/performers";
import type { BoxScene } from "@/api/box-types";
import type { StashBox } from "@/data/source-rows";
import type {
  CatalogListRow,
  OwnedStatus,
  SceneState,
} from "@/data/catalog-rows";
import { catalogRowToScene } from "@/data/catalog-scene";
import { libraryFlags } from "@/data/library-flags";
import { uniqueIds } from "@/lib/lists";

/** One box scene, the source it came from, and the images the card shows. */
export interface EntityWorkItem {
  box: StashBox;
  /** Brand label, e.g. "StashDB" — not the endpoint. */
  boxName: string;
  endpoint: string;
  scene: BoxScene;
  /** The cached r18 shot verdict, so the dialog's badge is instant. */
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
  /** The read's pager window; the single source for the numbers below it. */
  window?: CatalogWindow;
  /** The rows in this slice after the catalog's own filters. */
  count: number;
  /** The head was re-read on this call: the refresh interval ran out. */
  refreshed: boolean;
  /** The source itself answered "no more rows" — a filter-empty page is not one. */
  ended: boolean;
  fetchedAt: number;
  /** Whether the ownership mirror could be read on this pass, and its count. */
  owned: OwnedStatus | null;
}

/** The stream name for one entity's filmography (all its ids, sorted). */
export function entityStream(
  entityType: "performer" | "studio" | "tag",
  stashIds: readonly string[]
): string {
  return `entity:${entityType}:${uniqueIds(stashIds, { sorted: true }).join(",")}`;
}

function rowToItem(row: CatalogListRow, box: StashBox): EntityWorkItem {
  return {
    box: box,
    boxName: box.name || box.endpoint,
    endpoint: box.endpoint,
    scene: catalogRowToScene(row),
    shotsStatus: row.shots_status ?? "",
    state: row.state ?? "none",
    key: row.key,
    trendRank: typeof row.trend_rank === "number" ? row.trend_rank : null,
    trendTotal: typeof row.trend_total === "number" ? row.trend_total : null,
  };
}

/** The window and the rows every entity page read shares. */
interface EntityWorksInput {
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
  const ids = uniqueIds(stashIds);
  if (entityType === "studio") return { studio_ids: ids };
  if (entityType === "tag") return { tag_ids: ids };
  return { performer_ids: ids };
}

/** One page of a source list, the request both entity reads share. */
function loadStreamPage(
  input: EntityWorksInput,
  stream: string
): Promise<EntityWorksPage> {
  return catalogStream({
    endpoint: input.box.endpoint,
    stream,
    offset: input.offset,
    limit: input.limit,
    ...libraryFlags(input.includeOwned === true),
    sort: input.sort,
    direction: input.direction,
    seed: input.seed,
    q: input.q,
    criteria: input.criteria,
    quick: input.quick === true,
    ownedEntity: { kind: input.entityType, boxIds: input.stashIds },
  }).then((result) => pageFromStream(result, input.box));
}

/** The tab's read: the source's filmography, walked and stored on demand. */
export function loadStreamWorksPage(
  input: EntityWorksInput
): Promise<EntityWorksPage> {
  return loadStreamPage(input, entityStream(input.entityType, input.stashIds));
}

/** The ranking tab: the stored trending rank, narrowed to this entity. */
export function loadTrendWorksPage(
  input: EntityWorksInput
): Promise<EntityWorksPage> {
  return loadStreamPage(input, "trend");
}

function pageFromStream(
  result: Awaited<ReturnType<typeof catalogStream>> | undefined,
  box: StashBox
): EntityWorksPage {
  const rows = Array.isArray(result?.scenes) ? result.scenes : [];
  const items = rows.map((row) => rowToItem(row, box));
  return {
    items,
    window: result?.window,
    count: typeof result?.count === "number" ? result.count : items.length,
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

/** The page a store read answers: the whole filtered list as the window. */
function storedPage(
  scenes: CatalogListRow[] | undefined,
  count: number,
  box: StashBox
): EntityWorksPage {
  return {
    items: (scenes ?? []).map((row) => rowToItem(row, box)),
    count,
    window: { matched: count, reach: count, whole: true, ended: false },
    refreshed: false,
    ended: false,
    fetchedAt: 0,
    owned: null,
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
    ...libraryFlags(input.includeOwned === true),
    sort: input.sort,
    direction: input.direction,
    seed: input.seed,
    q: input.q,
    criteria: input.criteria,
    offset: input.offset,
    limit: input.limit,
  });
  const count = typeof result?.count === "number" ? result.count : 0;
  return storedPage(result?.scenes, count, input.box);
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
  return storedPage(result?.scenes, count, input.box);
}
