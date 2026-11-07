/**
 * The stash-box queries the page runs, through one injected client.
 *
 * The client carries the main bundle's rate limiter and its two list calls, so
 * this module has no dependency on the SDR bridge. Every query reports failure
 * as `null` rather than a partial page: a caller must never cache half an
 * answer as if it were the whole one.
 */

/** One configured source, as the page's own source picker describes it. */
export interface Box {
  endpoint: string;
  name?: string;
  host: string;
  apiKey?: string;
}

export interface ScenePage {
  scenes?: unknown[];
  count?: number | null;
  hasMore?: boolean | null;
}

export interface PerformerPage {
  performers?: Array<{
    id: string;
    name?: string;
    gender?: string | null;
    birth_date?: string | null;
    scene_count?: number | null;
    images?: Array<{ url?: string }> | null;
  }>;
}

export interface BoxClient {
  /** The main bundle's per-source rate limiter. */
  rateLimit<T>(task: () => Promise<T>): Promise<T>;
  listScenes(
    box: Box,
    input: Record<string, unknown>,
    timeoutMs: number
  ): Promise<ScenePage | null>;
  listPerformers(
    box: Box,
    input: Record<string, unknown>,
    timeoutMs: number
  ): Promise<PerformerPage | null>;
  /** Request timeout for the ordinary queries. */
  timeoutMs: number;
}

/** Performers asked for in one request. */
export const PERFORMER_BATCH = 100;
/** Cold loads in waves of three: kind to the source, fast enough to feel warm. */
export const BATCH_CONCURRENCY = 3;
/** The source does not cap `per_page`; a count-based stop covers a source that lowers it. */
export const BOX_PAGE_SIZE = 1000;
/** A hard stop, so a source that silently lowers `per_page` cannot page forever. */
export const BOX_MAX_PAGES = 50;
export const TRENDING_PER_PAGE = 30;
export const STUDIO_PAGE_SIZE = 100;

let client: BoxClient | null = null;

export function configureBoxClient(next: BoxClient | null): void {
  client = next;
}

function requireClient(): BoxClient {
  if (!client) throw new Error("box client is not configured");
  return client;
}

/** The shape the page's card and its save path both expect. */
export interface BoxItem<T = Record<string, unknown>> {
  endpoint: string;
  boxName?: string;
  box: { name?: string; endpoint: string; api_key: string };
  _dp: true;
  scene: T;
  images: unknown[];
  hasLocalPerformer?: boolean;
}

export function shapeBoxItem<T = Record<string, unknown>>(
  box: Box,
  rawScene: T
): BoxItem<T> {
  return {
    endpoint: box.endpoint,
    boxName: box.name,
    // The main bundle's modal and save path need the box (the API key is used
    // for the scene detail and performer age queries); `_dp` marks the item as
    // coming from this page.
    box: { name: box.name, endpoint: box.endpoint, api_key: box.apiKey || "" },
    _dp: true,
    scene: rawScene,
    images: (rawScene as { images?: unknown[] } | null)?.images ?? [],
  };
}

/**
 * One batch of performers' new scenes: `date > since` plus performers INCLUDES,
 * paged lazily. `null` means the batch failed; `[]` means it was empty.
 */
export function fetchScenesBatch(
  box: Box,
  performerStashIds: string[],
  sinceIsoDate: string | null
): Promise<unknown[] | null> {
  const api = requireClient();
  const out: unknown[] = [];
  let page = 1;

  function one(): Promise<ScenePage | null> {
    return api.rateLimit(() => {
      const input: Record<string, unknown> = {
        performers: { value: performerStashIds, modifier: "INCLUDES" },
        sort: "DATE",
        direction: "DESC",
        page,
        per_page: BOX_PAGE_SIZE,
      };
      // 0 = unlimited: no date filter at all (GraphQL's date.value cannot be null).
      if (sinceIsoDate) {
        input.date = { value: sinceIsoDate, modifier: "GREATER_THAN" };
      }
      return api.listScenes(box, input, api.timeoutMs);
    });
  }

  function next(
    pageResult: ScenePage | null
  ): Promise<unknown[] | null> | unknown[] | null {
    if (!pageResult?.scenes) return null; // no answer is not an empty answer
    for (const scene of pageResult.scenes) out.push(scene);
    // A count-based stop covers a source that lowers `per_page` under us.
    if (pageResult.count != null && out.length >= pageResult.count) return out;
    if (pageResult.scenes.length === 0 || pageResult.hasMore === false)
      return out;
    if (page >= BOX_MAX_PAGES) return out;
    page++;
    return one().then(next);
  }

  return Promise.resolve(one()).then(next) as Promise<unknown[] | null>;
}

let newScenesFlight: { key: string; value: Promise<unknown[] | null> } | null =
  null;

/**
 * Every performer's new scenes: batches of 100, three at a time. One failed
 * batch fails the whole result, so nothing partial is cached; a second call for
 * the same source and window joins the first.
 */
export function fetchNewScenesForPerformers(
  box: Box,
  performerStashIds: string[],
  sinceIsoDate: string | null,
  onProgress?: (done: number, total: number) => void
): Promise<unknown[] | null> {
  if (!performerStashIds.length) return Promise.resolve([]);
  const key = `${box.host}|${sinceIsoDate}|${performerStashIds.length}`;
  if (newScenesFlight && newScenesFlight.key === key) {
    return newScenesFlight.value;
  }

  const batches: string[][] = [];
  for (let i = 0; i < performerStashIds.length; i += PERFORMER_BATCH) {
    batches.push(performerStashIds.slice(i, i + PERFORMER_BATCH));
  }

  let merged: unknown[] = [];
  let index = 0;
  let done = 0;

  function runWave(): Promise<unknown[] | null> {
    if (index >= batches.length) return Promise.resolve(merged);
    const wave: string[][] = [];
    for (let w = 0; w < BATCH_CONCURRENCY && index < batches.length; w++) {
      wave.push(batches[index++] as string[]);
    }
    return Promise.all(
      wave.map((batch) => fetchScenesBatch(box, batch, sinceIsoDate))
    ).then((results) => {
      for (const result of results) {
        if (result == null) return null;
        merged = merged.concat(result);
      }
      done += wave.length;
      // Progress only feeds the loading line; it does not affect the data.
      onProgress?.(done, batches.length);
      return runWave();
    });
  }

  const request = runWave().then((all) => {
    if (all == null) return null;
    // A scene with two library performers arrives in two batches.
    const seen: Record<string, true> = {};
    const deduped: unknown[] = [];
    for (const scene of all) {
      const id = (scene as { id?: string } | null)?.id;
      if (!id || seen[id]) continue;
      seen[id] = true;
      deduped.push(scene);
    }
    return deduped;
  });

  newScenesFlight = { key, value: request };
  request
    .catch(() => undefined)
    .finally(() => {
      if (newScenesFlight?.value === request) newScenesFlight = null;
    });
  return request;
}

/** The source's own trending list: no library filter and no date window. */
export function fetchTrendingScenes(box: Box): Promise<unknown[] | null> {
  const api = requireClient();
  return api
    .rateLimit(() =>
      api.listScenes(
        box,
        {
          sort: "TRENDING",
          direction: "DESC",
          page: 1,
          per_page: TRENDING_PER_PAGE,
        },
        api.timeoutMs
      )
    )
    .then((page) => page?.scenes || null);
}

/** Favourite studios' new releases: one query, `studios INCLUDES`, paged lazily. */
export function fetchStudioScenes(
  box: Box,
  studioStashIds: string[],
  sinceIsoDate: string | null
): Promise<unknown[] | null> {
  const api = requireClient();
  const out: unknown[] = [];
  let page = 1;

  function one() {
    return api.rateLimit(() =>
      api.listScenes(
        box,
        {
          date: { value: sinceIsoDate, modifier: "GREATER_THAN" },
          studios: { value: studioStashIds, modifier: "INCLUDES" },
          sort: "DATE",
          direction: "DESC",
          page,
          per_page: STUDIO_PAGE_SIZE,
        },
        api.timeoutMs
      )
    );
  }

  function next(
    pageResult: ScenePage | null
  ): Promise<unknown[] | null> | unknown[] | null {
    if (!pageResult?.scenes) return null;
    for (const scene of pageResult.scenes) out.push(scene);
    if (pageResult.count != null && out.length >= pageResult.count) return out;
    if (pageResult.scenes.length === 0 || pageResult.hasMore === false)
      return out;
    page++;
    return one().then(next);
  }

  return Promise.resolve(one()).then(next) as Promise<unknown[] | null>;
}

export interface TrendingPerformer {
  stashId: string;
  name?: string;
  gender: string | null;
  birthDate: string | null;
  sceneCount: number;
  image: string | null;
}

export interface TrendingPerformersResult {
  performers: TrendingPerformer[];
  /** True when the wide query did not yield enough and genders were queried one by one. */
  degraded: boolean;
}

/**
 * Trending performers: one wide page (no gender filter — 1.5s against 6-19s),
 * filtered locally, and only a short result falls back to a query per gender.
 */
export function fetchTrendingPerformers(
  box: Box,
  perPage = 24,
  genders?: string[]
): Promise<TrendingPerformersResult> {
  const api = requireClient();
  const allowed: Record<string, true> = {};
  for (const gender of genders?.length ? genders : ["FEMALE"]) {
    allowed[gender] = true;
  }

  function shape(rows: NonNullable<PerformerPage["performers"]>) {
    return rows.map((row) => ({
      stashId: row.id,
      name: row.name,
      gender: row.gender || null,
      birthDate: row.birth_date || null,
      sceneCount: row.scene_count || 0,
      image: row.images?.[0]?.url || null,
    }));
  }

  /** Round-robin across genders, so the head is not all one of them. */
  function interleave(
    buckets: Array<NonNullable<PerformerPage["performers"]>>
  ): TrendingPerformer[] {
    const seen: Record<string, true> = {};
    const merged: NonNullable<PerformerPage["performers"]> = [];
    let longest = 0;
    for (const bucket of buckets) longest = Math.max(longest, bucket.length);
    for (let i = 0; i < longest && merged.length < perPage; i++) {
      for (let j = 0; j < buckets.length && merged.length < perPage; j++) {
        const row = (buckets[j] as NonNullable<PerformerPage["performers"]>)[i];
        if (!row || seen[row.id]) continue;
        seen[row.id] = true;
        merged.push(row);
      }
    }
    return shape(merged);
  }

  return api
    .rateLimit(() =>
      api.listPerformers(
        box,
        {
          sort: "LAST_SCENE",
          direction: "DESC",
          page: 1,
          per_page: Math.max(perPage * 3, 90),
        },
        api.timeoutMs
      )
    )
    .then((data) => {
      const rows = data?.performers || [];
      const kept = rows.filter((row) => row.gender && allowed[row.gender]);
      if (kept.length >= Math.min(perPage, 12)) {
        const buckets = Object.keys(allowed).map((gender) =>
          kept.filter((row) => row.gender === gender)
        );
        return { performers: interleave(buckets), degraded: false };
      }
      // Degraded path: one query per gender, with a longer timeout.
      return Promise.all(
        Object.keys(allowed).map((gender) =>
          api
            .rateLimit(() =>
              api.listPerformers(
                box,
                {
                  gender,
                  sort: "LAST_SCENE",
                  direction: "DESC",
                  page: 1,
                  per_page: perPage,
                },
                20_000
              )
            )
            .then((page) => page?.performers || [])
            .catch(() => [])
        )
      ).then((perGender) => ({
        performers: interleave(perGender),
        degraded: true,
      }));
    });
}
