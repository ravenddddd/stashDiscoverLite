/**
 * The source and the window every Discover dataset is read with.
 *
 * `resolveBase` turns the settings, the address's page layer and the browser's
 * pick into the source, the release window, the scene state, the cache scope
 * and the filter dialog's criteria. The dataset entry points — the film lists
 * in `scenes.ts` and the performer lists in `performers.ts` — all build on
 * this one answer, so they cannot disagree about which source they read or
 * which window they are in.
 */
import { sceneFilterValues } from "@/config/list-preferences";
import type { SceneStateFilter } from "@/config/scene-state";
import { searchNeedsCache, type SearchBy } from "@/config/search";
import { sortNeedsCache } from "@/config/sort";
import { setCachedOnly } from "@/features/filter/criteria";
import { filterFromPage, filterNeedsCache } from "@/features/filter/host";
import {
  criteriaSeeded,
  readSceneCriteria,
  seedSceneCriteria,
} from "@/features/filter/scene-criteria";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import { sourcePick } from "@/stores/source-pick";
import { MAX_STREAM_PAGE_SIZE, usePageStore } from "../state";
import type { StashBox } from "@/data/source-rows";
import { type LinkedPerformer, resolveSource, type Source } from "./source";

/** The fallback window for a read the caller gave no window for. */
const DEFAULT_STREAM_LIMIT = 30;

/** A non-negative integer from an unknown value. */
export function toInt(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

/** The window one stream read asks for: the caller's, or the fallback one. */
export function streamLimit(opts: DatasetOptions): number {
  const asked = opts.limit ?? opts.perPage ?? DEFAULT_STREAM_LIMIT;
  const integer = Number.isFinite(asked) ? Math.floor(asked) : 0;
  return Math.min(Math.max(integer, 1), MAX_STREAM_PAGE_SIZE);
}

export interface DatasetDeps {
  getStashBoxes(): Promise<StashBox[]>;
  readPluginSettings(): Promise<Record<string, unknown>>;
  recentCutoffDate(days: number): string | null;
  loadLinked(endpoints: readonly string[] | null): Promise<LinkedPerformer[]>;
}

let deps: DatasetDeps | null = null;

export function configureDatasets(next: DatasetDeps | null): void {
  deps = next;
}

export function requireDeps(): DatasetDeps {
  if (!deps) throw new Error("datasets are not configured");
  return deps;
}

/** The resolved source and the windows every dataset is fetched with. */
export interface DiscoverBase {
  boxes: StashBox[];
  yml: Record<string, unknown>;
  source: Source;
  since: string | null;
  /** The settings switch "include unreleased"; off shows released only. */
  includeUpcoming: boolean;
  /** The tri-state scene filter: normal, wanted or hidden. */
  sceneState: SceneStateFilter;
  /** The lists read the stored rows only (config/list-preferences). */
  cacheOnly: boolean;
  /** The list includes scenes the library already owns. */
  includeOwned: boolean;
  /** The filter dialog's criteria; asking for one forces a stored-row read. */
  criteria: Record<string, unknown> | undefined;
}

/** What a caller may pass to any dataset entry point. */
export interface DatasetOptions {
  force?: boolean;
  /** Start the source list over: clear its stored pages and clock first. */
  reset?: boolean;
  /**
   * The page's first paint: answer from the stored rows only (no ownership
   * mirror refresh, no source walk). The normal read follows and replaces it.
   */
  quick?: boolean;
  perPage?: number;
  /** The window a streamed list is read with (see `page-data`). */
  offset?: number;
  limit?: number;
  /** The stored-rows order a local read uses (config/sort). */
  sort?: string;
  direction?: "asc" | "desc";
  /** The shuffle seed, for `random`. */
  seed?: number;
  /** The page layer's free-text search (config/search). */
  q?: string;
  /** The field search mode queries through queryScenes (`code` or `title`). */
  by?: SearchBy;
}

function parseDays(value: unknown, fallback: number): number {
  const parsed =
    typeof value === "number"
      ? value
      : Number.parseInt(String(value ?? ""), 10);
  // There is no "unlimited": the range always truncates, and Sync would walk
  // until the request limit on every pass. Zero and junk take the default.
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

// resolveBase: the source and the window from the plugin settings.
export function resolveBase(): Promise<DiscoverBase> {
  return Promise.all([
    requireDeps().getStashBoxes(),
    requireDeps().readPluginSettings(),
  ]).then((r) => {
    const boxes = (r[0] || []).filter((b) => b?.endpoint);
    const yml = r[1] || {};
    const { navigation, query } = usePageStore.getState();
    // The list views' own source first (the address), then the browser's pick,
    // then the settings' order.
    const src = resolveSource(
      boxes,
      yml,
      navigation.sourceEndpoint || sourcePick()
    );
    if (!src) throw { sdlKind: "no-box", message: "no stash-box configured" };
    // One window for both jobs: `Sync` crawls it, and the feed shows it. The
    // old page-level lookback was a second number that could disagree with
    // what had actually been fetched.
    const recentDays = parseDays(yml.recentDays, 30);
    const since = requireDeps().recentCutoffDate(recentDays);
    // The window, the scene state and the cache scope are criteria on these
    // lists. An address that names none is a fresh list: the browser's pick and
    // the settings answer this read, so it is not a slice of the wrong one.
    // A list that names them — including one the reader cleared — keeps its
    // own answers (see `scene-criteria`).
    const defaults = sceneFilterValues(yml);
    const seeded = criteriaSeeded(query.criteria);
    let film = filterFromPage(
      { criteria: query.criteria },
      FilmListFilterOptions
    );
    if (!seeded) film = seedSceneCriteria(film, defaults);
    const read = readSceneCriteria(film, defaults, seeded);
    // A stored-rows order or search implies the cache too (config/sort,
    // config/search): the source only serves its own date feed or ranking,
    // and has no search at all.
    const cacheOnly =
      read.cacheOnly ||
      sortNeedsCache(navigation.view, {
        key: query.sortKey,
        dir: query.sortDir,
      }) ||
      searchNeedsCache(navigation.view, query.search) ||
      filterNeedsCache({ criteria: film.criteriaQueryParams() });
    // The sort/search that made this a cached read must be visible to the
    // server as the same scope; without the criterion it drops both fields
    // and walks the source.
    if (cacheOnly) film = setCachedOnly(film, true);
    return {
      boxes: boxes,
      yml: yml,
      source: src,
      since: since,
      includeUpcoming: read.includeUpcoming,
      sceneState: read.sceneState ?? "normal",
      criteria: film.criteria.length ? film.makeFilter() : {},
      cacheOnly: cacheOnly,
      includeOwned: read.includeOwned,
    };
  });
}
