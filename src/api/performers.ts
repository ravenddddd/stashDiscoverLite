/**
 * The performers page's backend list.
 *
 * The aggregation over stored scenes, the scene filters, the search and the
 * ordering happen in the plugin process; the browser asks for one window and
 * draws it. `local` is the subscription feed's performers; `co` is the
 * performers who co-star with the followed ones across the cached scenes.
 */
import { sceneStateQuery, type SceneStateFilter } from "@/config/scene-state";
import type { CatalogScenesResult } from "./catalog";
import { runPluginOp } from "./plugin-op";

export type PerformerListMode = "local" | "co" | "hot" | "cached" | "row";

/** The deep-link lookup: one performer by source id, not a list. */
const PERFORMER_ROW_MODE: PerformerListMode = "row";

export interface PerformerListQuery {
  endpoint: string;
  mode: PerformerListMode;
  /** `row`: the performer's source id. */
  id?: string;
  offset?: number;
  limit?: number;
  /** The toolbar's sort key; empty is the list's own order. */
  sort?: string;
  direction?: "asc" | "desc";
  /** The `random` sort's seed: the same seed keeps the order across pages. */
  seed?: number;
  q?: string;
  includeUpcoming?: boolean;
  sceneState?: SceneStateFilter;
  /** `co`: whether the library's own performers may appear as co-stars. */
  includeLibrary?: boolean;
  /** The filter dialog's criteria, as the store's `{type: {value, modifier}}`. */
  criteria?: Record<string, unknown>;
}

/** One performer, as the store aggregated it. */
export interface PerformerListRow {
  id: string;
  local_id: string;
  name: string;
  image: string | null;
  /** The cached file for that portrait, when the plugin has it. */
  image_local?: string;
  favorite: boolean;
  gender: string | null;
  birth_date: string | null;
  country: string | null;
  /** The number this list is about (new works for `local`). */
  scene_count: number;
  image_count: number;
  newest: string;
  state: "subscribed" | "ignored" | null;
  in_library: boolean;
  /** `hot`: the performer's place in the stored ranking. */
  rank?: number;
  /** `co`: who this performer co-stars with, by shared scene count. */
  co_with?: Array<{
    id: string;
    name: string;
    count: number;
    /** The followed performer's library portrait, for the popover row. */
    image?: string | null;
    local_id?: string;
  }>;
}

export interface PerformerListResult {
  endpoint: string;
  mode: string;
  performers: PerformerListRow[];
  total: number;
  offset: number;
  limit: number;
  /** `local`: how many performers the reader follows on this source. */
  linked?: number;
}

export async function performerList(
  query: PerformerListQuery
): Promise<PerformerListResult> {
  const sceneState = sceneStateQuery(query.sceneState ?? "normal");
  return runPluginOp<PerformerListResult>({
    mode: "store",
    op: "performers.list",
    payload: {
      endpoint: query.endpoint,
      mode: query.mode,
      id: query.id,
      offset: query.offset,
      limit: query.limit,
      sort: query.sort,
      direction: query.direction,
      seed: query.seed,
      q: query.q,
      criteria: query.criteria,
      include_upcoming: query.includeUpcoming === true,
      include_library: query.includeLibrary === true,
      only_wanted: sceneState.onlyWanted === true,
      only_ignored: sceneState.onlyIgnored === true,
      exclude_wanted: sceneState.excludeWanted === true,
      include_ignored: sceneState.includeIgnored === true,
    },
  });
}

/**
 * One performer by source id, for a page addressed at them (a deep link).
 *
 * `null` means the store has no record: the performer was never in a synced
 * scene, and the page keeps its own link fallback.
 */
export async function performerRow(
  endpoint: string,
  id: string
): Promise<PerformerListRow | null> {
  const result = await performerList({
    endpoint,
    mode: PERFORMER_ROW_MODE,
    id,
    offset: 0,
    limit: 1,
  });
  return result.performers?.[0] ?? null;
}

export interface PerformerScenesQuery {
  endpoint: string;
  /** The performer's id on that source. */
  performerId: string;
  includeUpcoming?: boolean;
  sceneState?: SceneStateFilter;
  q?: string;
  criteria?: Record<string, unknown>;
  limit?: number;
  offset?: number;
}

/**
 * One performer's missing scenes that a followed performer also appears in.
 *
 * The performer page's co-starred tab: the same scenes the co list counts
 * for them, minus what the library owns.
 */
export async function performerScenes(
  query: PerformerScenesQuery
): Promise<CatalogScenesResult> {
  const sceneState = sceneStateQuery(query.sceneState ?? "normal");
  return runPluginOp<CatalogScenesResult>({
    mode: "store",
    op: "performers.scenes",
    payload: {
      endpoint: query.endpoint,
      performer_id: query.performerId,
      include_upcoming: query.includeUpcoming === true,
      q: query.q,
      criteria: query.criteria,
      limit: query.limit,
      offset: query.offset,
      only_wanted: sceneState.onlyWanted === true,
      only_ignored: sceneState.onlyIgnored === true,
      exclude_wanted: sceneState.excludeWanted === true,
      include_ignored: sceneState.includeIgnored === true,
    },
  });
}
