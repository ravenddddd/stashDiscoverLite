/**
 * The performer/studio tab, read from the local catalog through one stream.
 *
 * Opening the tab says two things: how many scenes the source lists for this
 * entity, and how many the library already owns. The difference is the pager's
 * count; the rows themselves are fetched on demand, one source page at a time,
 * and stored (`stream_state`) so paging back is a local read.
 */
import { catalogStream } from "@/api/catalog";
import type { BoxScene } from "@/api/box-types";
import type { StashBox } from "@/config/boxes";
import { type SceneStateFilter, sceneStateQuery } from "@/config/scene-state";
import type { SceneState } from "@/data/catalog-rows";
import { catalogDetailToScene, catalogRowToScene } from "@/data/catalog-scene";

// Re-exported: the tab's own readers and their tests import them from here.
export { catalogDetailToScene, catalogRowToScene };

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
  /** owned | wanted | ignored | none, from the store. */
  state?: SceneState;
  /** `<endpoint>:<id>`, the decision key. */
  key?: string;
}

export type CatalogTabItem = MissingSceneItem;

export interface CatalogTabPage {
  items: CatalogTabItem[];
  /** The rows in this slice after the catalog's own filters. */
  count: number;
  /** The source's count for this entity (all pages). */
  total: number;
  /** Of those, the ones already released. */
  releasedTotal: number | null;
  /** Rows the stored pages hold. */
  stored: number;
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

export async function loadCatalogTabPage(input: {
  box: StashBox;
  entityType: "performer" | "studio" | "tag";
  stashIds: string[];
  offset: number;
  limit: number;
  /** The tri-state filter: normal, wanted or ignored. */
  sceneState: SceneStateFilter;
  /** The toolbar toggle: false includes scenes that are not out yet. */
  releasedOnly: boolean;
  /** Cache-only: the server answers from the store, no source walk. */
  cacheOnly: boolean;
  /** The stored-rows order (config/sort); only read when `cacheOnly`. */
  sort?: string;
  direction?: "asc" | "desc";
  seed?: number;
  /** The stored-rows search (config/search); only read when `cacheOnly`. */
  q?: string;
  /** The filter dialog's criteria; asking for one makes the read cached. */
  criteria?: Record<string, unknown>;
  /** The first paint: answer from the stored rows only, no mirrors or walk. */
  quick?: boolean;
}): Promise<CatalogTabPage> {
  const result = await catalogStream({
    endpoint: input.box.endpoint,
    stream: entityStream(input.entityType, input.stashIds),
    offset: input.offset,
    limit: input.limit,
    missingOnly: true,
    ...sceneStateQuery(input.sceneState),
    includeUpcoming: !input.releasedOnly,
    cachedOnly: input.cacheOnly,
    sort: input.sort,
    direction: input.direction,
    seed: input.seed,
    q: input.q,
    criteria: input.criteria,
    quick: input.quick === true,
    // The count and the "missing" rows share one read, so they agree by
    // construction; a failed read of Stash's database marks both.
    ownedEntity: { kind: input.entityType, boxIds: input.stashIds },
  });
  const rows = Array.isArray(result?.scenes) ? result.scenes : [];
  const items: CatalogTabItem[] = rows.map((row) => ({
    box: input.box,
    boxName: input.box.name || input.box.endpoint,
    endpoint: input.box.endpoint,
    scene: catalogRowToScene(row),
    images: (row.images ?? []).map((url) => ({ url, type: "image" })),
    shotsStatus: row.shots_status ?? "",
    state: row.state ?? "none",
    key: row.key,
  }));
  return {
    items,
    count: typeof result?.count === "number" ? result.count : items.length,
    total: typeof result?.total === "number" ? result.total : 0,
    releasedTotal:
      typeof result?.released_total === "number" ? result.released_total : null,
    stored: typeof result?.stored === "number" ? result.stored : 0,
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
