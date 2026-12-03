/**
 * The performers page's backend list.
 *
 * The aggregation over stored scenes, the scene filters, the search and the
 * ordering happen in the plugin process; the browser asks for one window and
 * draws it. `local` is the subscription feed's performers; `co` is the
 * performers who co-star with the followed ones across the cached scenes.
 */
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

/** One library performer's link to one source, with the record's state. */
export interface LinkedPerformerRow {
  local_id: string;
  stash_id: string;
  endpoint: string;
  name: string;
  image: string | null;
  favorite: boolean;
  scene_count: number;
  gender: string | null;
  birth_date: string | null;
  country: string | null;
  state: "subscribed" | "ignored" | null;
}

/**
 * Every library performer's source links, from the plugin process.
 *
 * The subscription feed groups its scenes by followed performer, and the
 * entity page resolves a source id to its local record; both need the whole
 * linked set, not only the subscribed rows. `endpoints` narrows the links.
 */
export async function linkedPerformers(
  endpoints?: readonly string[] | null
): Promise<LinkedPerformerRow[]> {
  const result = await runPluginOp<{ performers?: LinkedPerformerRow[] }>({
    mode: "store",
    op: "performers.linked",
    payload: endpoints ? { endpoints } : {},
  });
  return Array.isArray(result?.performers) ? result.performers : [];
}

export async function performerList(
  query: PerformerListQuery
): Promise<PerformerListResult> {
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
  q?: string;
  /**
   * The whole scene filter: the dialog's criteria plus the window and the
   * scene state the tab is on. The caller owns those two (`entity-panel`
   * builds them from the panel's filters), so this stays one pass-through.
   */
  criteria?: Record<string, unknown>;
  /** The stored-rows order the list is on (config/sort). */
  sort?: string;
  direction?: "asc" | "desc";
  /** The shuffle seed, for `random`. */
  seed?: number;
  limit?: number;
  offset?: number;
}

/**
 * One performer's missing scenes that a followed performer also appears in.
 *
 * The performer page's co-starred tab: the same scenes the co list counts
 * for them, minus what the library owns. The criteria are the list's own
 * (`released`, `scene_state`, and the dialog's); `catalog.scenes` ignores the
 * keys it does not own.
 */
export async function performerScenes(
  query: PerformerScenesQuery
): Promise<CatalogScenesResult> {
  return runPluginOp<CatalogScenesResult>({
    mode: "store",
    op: "performers.scenes",
    payload: {
      endpoint: query.endpoint,
      performer_id: query.performerId,
      q: query.q,
      criteria: query.criteria ?? {},
      sort: query.sort,
      direction: query.direction,
      seed: query.seed,
      limit: query.limit,
      offset: query.offset,
    },
  });
}
