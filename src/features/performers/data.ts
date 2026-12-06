/**
 * The performer lists: the performers page's window and the overview's three
 * modules.
 *
 * The store aggregates, filters, searches, orders and pages these lists; the
 * entry points send the window and shape the rows into the page's cards.
 */
import {
  performerList,
  type PerformerListMode,
  type PerformerListResult,
} from "@/api/performers";
import { defaultPerformerFilter } from "@/config/list-preferences";
import { performerFilterInput } from "@/features/filter/performers/model";
import { pageState } from "@/features/discover/state";
import {
  resolveBase,
  streamLimit,
  toInt,
  type DatasetOptions,
  type DiscoverBase,
} from "@/features/discover/data/base";
import type { Source } from "@/features/discover/data/source";

/**
 * The performers page's backend list, one window at a time.
 *
 * The store aggregates the list, applies the scene filters, searches and
 * orders it; the page draws the window. `co` is still the old derived list
 * (it moves with its own semantic change), so this entry point refuses it.
 */
export interface PerformersListData {
  source: Source;
  performers: Array<{
    id: string;
    localId: string;
    name: string;
    image: string | null;
    /** The cached file for a source portrait, when the plugin has it. */
    imageLocal: string;
    favorite: boolean;
    gender: string | null;
    birthDate: string | null;
    country: string | null;
    sceneCount: number;
    newest: string;
    state: "subscribed" | "ignored" | null;
    inLibrary: boolean;
    /** `hot`: the performer's place in the stored ranking. */
    rank: number | null;
    /** `co`: who this performer co-stars with, by shared scene count. */
    coWith: Array<{
      id: string;
      name: string;
      count: number;
      /** The followed performer's library portrait. */
      image: string;
      localId: string;
    }>;
  }>;
  total: number;
  offset: number;
  limit: number;
  /** `local`: the performers the reader follows on this source. */
  linked: number | null;
}

/** The library default for a module that has no criteria of its own. */
function includeLibraryOf(base: DiscoverBase): boolean {
  return defaultPerformerFilter(base.yml).lib;
}

function performersResult(
  base: DiscoverBase,
  result: {
    performers?: PerformerListResult["performers"];
    total?: number;
    offset?: number;
    limit?: number;
    linked?: number;
  }
): PerformersListData {
  return {
    source: base.source,
    performers: (result.performers || []).map((row) => ({
      id: row.id,
      localId: row.local_id,
      name: row.name,
      image: row.image,
      imageLocal: row.image_local || "",
      favorite: row.favorite === true,
      gender: row.gender,
      birthDate: row.birth_date,
      country: row.country,
      sceneCount: toInt(row.scene_count),
      newest: row.newest || "",
      state:
        row.state === "subscribed" || row.state === "ignored"
          ? row.state
          : null,
      inLibrary: row.in_library === true,
      rank: typeof row.rank === "number" && row.rank > 0 ? row.rank : null,
      coWith: Array.isArray(row.co_with)
        ? row.co_with.map((entry) => ({
            id: String(entry.id || ""),
            name: String(entry.name || ""),
            count: toInt(entry.count),
            image: String(entry.image || ""),
            localId: String(entry.local_id || ""),
          }))
        : [],
    })),
    total: toInt(result.total),
    offset: toInt(result.offset),
    limit: toInt(result.limit),
    linked: typeof result.linked === "number" ? result.linked : null,
  };
}

/**
 * One backend page of the performers list the view is on.
 *
 * All four modes are aggregated, filtered, searched, ordered and paged by the
 * store; this entry point sends the window the view is on.
 */
export function getPerformersData(
  opts: DatasetOptions = {}
): Promise<PerformersListData> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const mode = pageState.perfSource;
    const offset = Math.max(0, toInt(opts.offset));
    const limit = streamLimit(opts);
    // The local list's rows are all library records; a library criterion left
    // in the address would empty it. The view clears it too; the read must not
    // wait for that pass.
    const criteria = performerFilterInput(pageState.criteria);
    if (mode === "local" && criteria) delete criteria.library;
    return performerList({
      endpoint: base.source.endpoint,
      mode,
      offset,
      limit,
      sort: pageState.perfSort,
      direction: pageState.perfSortDir === "desc" ? "desc" : "asc",
      seed: pageState.perfSeed ?? undefined,
      q: opts.q || undefined,
      // The release window, the scene state and the library switch are
      // criteria now; the store reads them before it aggregates.
      // The criteria (the dialog's, the sidebar's and the quick buttons')
      // are the store's to apply, before it counts and pages the list. An
      // empty object still says "this read is criteria-driven", so the store
      // applies the natural release window and scene state.
      criteria: criteria ?? {},
    }).then((result) => performersResult(base, result));
  });
}

const LOCAL_STARS_MODE: PerformerListMode = "local";
const CO_STARS_MODE: PerformerListMode = "co";
const HOT_STARS_MODE: PerformerListMode = "hot";

/** An overview module's scene-set criteria, from the page's resolved base. */
function performerSceneCriteria(base: DiscoverBase): Record<string, unknown> {
  const criteria: Record<string, unknown> = {
    // An absent library criterion is both local and remote.
    // An absent release criterion is both ends of the window; the scene
    // state is always a choice (normal is selected, not implied).
    scene_state: {
      value: [base.sceneState],
      modifier: "INCLUDES",
    },
  };
  if (!includeLibraryOf(base)) {
    criteria.library = {
      value: ["remote"],
      modifier: "INCLUDES",
    };
  }
  if (!base.includeUpcoming) {
    criteria.released = {
      value: ["released"],
      modifier: "INCLUDES",
    };
  }
  return criteria;
}

/** A small ranking window for the overview's module. */
export function getHotStarsData(
  opts: DatasetOptions = {}
): Promise<PerformersListData> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const limit = Math.max(1, toInt(opts.limit) || 60);
    return performerList({
      endpoint: base.source.endpoint,
      mode: HOT_STARS_MODE,
      offset: 0,
      limit,
      q: opts.q || undefined,
      criteria: performerSceneCriteria(base),
    }).then((result) => performersResult(base, result));
  });
}

/** A small co-star window for the overview's module. */
export function getCoStarsData(
  opts: DatasetOptions = {}
): Promise<PerformersListData> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const limit = Math.max(1, toInt(opts.limit) || 60);
    return performerList({
      endpoint: base.source.endpoint,
      mode: CO_STARS_MODE,
      offset: 0,
      limit,
      q: opts.q || undefined,
      criteria: performerSceneCriteria(base),
    }).then((result) => performersResult(base, result));
  });
}

/**
 * A small subscription-feed window for the overview's "Subscribed (recent)"
 * module: the same `performers.list mode=local` the performers page's first
 * tab draws.
 */
export function getLocalStarsData(
  opts: DatasetOptions = {}
): Promise<PerformersListData> {
  opts = opts || {};
  return resolveBase().then((base) => {
    const limit = Math.max(1, toInt(opts.limit) || 60);
    const criteria = performerSceneCriteria(base);
    // The local list's rows are all library records; a remote-only criterion
    // would empty it.
    delete criteria.library;
    return performerList({
      endpoint: base.source.endpoint,
      mode: LOCAL_STARS_MODE,
      offset: 0,
      limit,
      q: opts.q || undefined,
      criteria,
    }).then((result) => performersResult(base, result));
  });
}
