import { type StashBox, boxKey } from "../config/boxes";
import { type SdrError, sdrError } from "../lib/errors";
import { asArr } from "../lib/format";
import {
  BOX_MAX_RETRIES,
  BOX_RETRY_BUDGET,
  BOX_TIMEOUT_MS,
  boxGateTake,
  boxHostOf,
  boxPenalize,
  parseRetryAfter,
  retryWaitFor,
  sleepMs,
} from "../lib/http";
import { BOX_SCENE_FIELDS } from "./box-fields";
import { callBoxGQL } from "./boxes";
import {
  type BoxScene,
  type TpdbKind,
  filterIds,
  tpdbBatchPath,
  tpdbPagePaths,
  tpdbResult,
  tpdbScene,
  tpdbStampStudio,
} from "./tpdb-map";

/**
 * ThePornDB's REST adapter.
 *
 * TPDB's stash-box list queries (`queryScenes`/`queryStudios`) answer HTTP 200
 * with `scenes: null` — a server-side fault, reported upstream as "TPDB API
 * error". Its single-record queries still work, so the scene list goes through
 * its public REST API instead; the `site.uuid` in a REST response is the same
 * id a stash-box would use for the studio.
 *
 * uuid → integer id is the awkward part: the REST batch filter only accepts
 * integer keys. Integer ids are stable, so the conversion is cached in
 * localStorage and costs one request ever. A performer's site-level record
 * (`is_parent: false`) cannot be queried — it 404s — so it is recorded as bad
 * for a week, and the name fallback is tried when a name is known.
 */

const TPDB_RE = /theporndb\.net/i;
const TPDB_GATE_KEY = "https://api.theporndb.net";
const TPDB_ID_CACHE_KEY = "sdr.tpdb.intIds";

/** The batch page cap: five pages of 100 is as far back as the first screen goes. */
export const TPDB_MAX_PAGES_BATCH = 5;
/** The batch time budget; over it, the result is reported as truncated. */
export const TPDB_BATCH_BUDGET_MS = 8000;
/** A failed id resolution is not retried for a week. */
const TPDB_BAD_TTL_MS = 7 * 24 * 3600 * 1000;

export interface BoxScenePage {
  count: number;
  scenes: BoxScene[];
  hasMore: boolean;
  truncated?: boolean;
  skipped?: string[];
}

export interface BoxPerformer {
  id: string | number;
  name: string;
  gender: "FEMALE" | "MALE" | null;
  birth_date: string | null;
  images: Array<{ url: string }>;
  scene_count: number;
}

export interface BoxPerformerPage {
  count: number;
  performers: BoxPerformer[];
}

export interface BoxListOptions {
  /** Used when a performer's id cannot be queried and a name match is possible. */
  nameHint?: string;
  /** Called when a performer was found by name rather than by id. */
  onNameMatch?: (endpoint: string) => void;
}

interface IdEntry {
  id?: number;
  p?: number;
  bad?: 1;
  t?: number;
}

let idMap: Record<string, IdEntry> | null = null;
const lastPage: Record<string, number> = {};
const nameCache: Record<string, number | null> = {};

export function isTPDBBox(box: StashBox | null | undefined): boolean {
  return !!box && TPDB_RE.test(String(box.endpoint || ""));
}

/** Clears the in-memory caches. For tests and for a full reload. */
export function resetTpdbCaches(): void {
  idMap = null;
  for (const key of Object.keys(lastPage)) delete lastPage[key];
  for (const key of Object.keys(nameCache)) delete nameCache[key];
}

function tpdbIdMap(): Record<string, IdEntry> {
  if (idMap) return idMap;
  try {
    idMap =
      (JSON.parse(localStorage.getItem(TPDB_ID_CACHE_KEY) || "{}") as Record<
        string,
        IdEntry
      >) || {};
  } catch {
    idMap = {};
  }
  return idMap;
}

function tpdbIdRemember(uuid: string, intId: number, isParent: boolean): void {
  const map = tpdbIdMap();
  map[uuid] = { id: intId, p: isParent ? 1 : 0 };
  try {
    localStorage.setItem(TPDB_ID_CACHE_KEY, JSON.stringify(map));
  } catch {
    // A full quota does not stop the query.
  }
}

function tpdbIdRememberBad(uuid: string): void {
  const map = tpdbIdMap();
  map[uuid] = { bad: 1, t: Date.now() };
  try {
    localStorage.setItem(TPDB_ID_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore.
  }
}

interface TpdbContext {
  attempt: number;
  deadline: number;
}

/** One request, with the TPDB-specific 401 single retry and failure kinds. */
async function tpdbGet(
  box: StashBox,
  path: string,
  timeoutMs?: number,
  isRetry = false,
  context?: TpdbContext
): Promise<unknown> {
  const ctx = context ?? {
    attempt: 0,
    deadline: Date.now() + BOX_RETRY_BUDGET,
  };

  async function once(): Promise<unknown> {
    const wait = boxGateTake(TPDB_GATE_KEY);
    if (wait > 0) await sleepMs(wait);

    const controller =
      typeof AbortController === "undefined" ? null : new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller?.abort();
    }, timeoutMs || BOX_TIMEOUT_MS);

    try {
      const headers: Record<string, string> = { Accept: "application/json" };
      if (boxKey(box)) headers.Authorization = `Bearer ${boxKey(box)}`;

      let response: Response;
      try {
        response = await fetch(`https://api.theporndb.net${path}`, {
          headers,
          signal: controller ? controller.signal : undefined,
        });
      } catch (error) {
        const failure = error as Error | undefined;
        if (timedOut || failure?.name === "AbortError") {
          throw sdrError("timeout", "timeout");
        }
        throw sdrError("network", failure?.message || "network error");
      }

      if (!response.ok) {
        if (response.status === 429) {
          boxPenalize(TPDB_GATE_KEY);
          const error = sdrError("ratelimit", "HTTP 429");
          error.retryAfterMs =
            parseRetryAfter(response.headers?.get?.("Retry-After")) ??
            undefined;
          throw error;
        }
        // A 401 is occasionally a transient auth failure; retry it once with a
        // short pause. A second 401 is a wrong key, and a 403 never retries.
        if (response.status === 401 && !isRetry) {
          clearTimeout(timer);
          await sleepMs(600);
          return await tpdbGet(box, path, timeoutMs, true, ctx);
        }
        const error = sdrError(
          response.status === 401 || response.status === 403
            ? "auth"
            : "blocked",
          `HTTP ${response.status}`
        );
        // The caller distinguishes "record not here" (404) from a real failure.
        error.status = response.status;
        throw error;
      }

      try {
        return await response.json();
      } catch {
        throw sdrError("parse", "non-JSON response");
      }
    } catch (error) {
      if ((error as Partial<SdrError>)?.sdrKind) throw error;
      throw sdrError("unknown", (error as Error)?.message || String(error));
    } finally {
      clearTimeout(timer);
    }
  }

  for (;;) {
    try {
      return await once();
    } catch (error) {
      const wait = retryWaitFor(error, ctx);
      if (wait === null) {
        const failure = error as Partial<SdrError>;
        if (failure.sdrKind === "ratelimit" && ctx.attempt > 0) {
          failure.message = `${failure.message || "HTTP 429"}, retried ${ctx.attempt}x`;
        }
        throw error;
      }
      ctx.attempt++;
      console.warn(
        `[sdr] 429 ${boxHostOf(TPDB_GATE_KEY)} retry ${ctx.attempt}/${BOX_MAX_RETRIES} in ${wait}ms`
      );
      await sleepMs(wait);
    }
  }
}

/** One uuid → its integer id, or null. Failures skip this id, they do not throw. */
async function tpdbResolveId(
  box: StashBox,
  kind: TpdbKind,
  uuid: string,
  timeoutMs?: number
): Promise<number | null> {
  const key = String(uuid || "").trim();
  if (!key) return null;

  const hit = tpdbIdMap()[key];
  if (hit) {
    if (hit.id) return hit.p ? hit.id : null;
    if (hit.bad && Date.now() - (hit.t ?? 0) < TPDB_BAD_TTL_MS) return null;
  }

  const path =
    (kind === "studio" ? "/sites/" : "/performers/") + encodeURIComponent(key);
  try {
    const json = await tpdbGet(box, path, timeoutMs);
    const raw = asObject(json);
    const data = asObject(raw.data ?? raw);
    if (kind === "studio") {
      const studioId = data.id != null ? Number(data.id) : null;
      if (studioId != null) tpdbIdRemember(key, studioId, true);
      else tpdbIdRememberBad(key);
      return studioId;
    }
    const id = data._id != null ? Number(data._id) : null;
    const parent = data.is_parent !== false;
    if (id != null && parent) {
      tpdbIdRemember(key, id, true);
      return id;
    }
    tpdbIdRememberBad(key);
    return null;
  } catch (error) {
    // Only a real 404 means the record is gone. A network blip or a timeout
    // must not hide this performer for a week.
    if ((error as SdrError)?.status === 404) tpdbIdRememberBad(key);
    return null;
  }
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * The name fallback: an exact-name parent record.
 *
 * No fuzzy matching on purpose — the same name on TPDB is often several
 * different people, and the id we were given is the only thing that tells them
 * apart.
 */
async function tpdbNameLookup(
  box: StashBox,
  name: string,
  timeoutMs?: number,
  options: BoxListOptions = {}
): Promise<number | null> {
  const query = String(name || "").trim();
  if (!query) return null;

  const cacheKey = `${box.endpoint}|${query.toLowerCase()}`;
  // biome-ignore lint/suspicious/noPrototypeBuiltins: Object.hasOwn is newer than the target
  if (Object.prototype.hasOwnProperty.call(nameCache, cacheKey)) {
    return nameCache[cacheKey] ?? null;
  }

  try {
    const json = await tpdbGet(
      box,
      `/performers?q=${encodeURIComponent(query)}&per_page=10`,
      timeoutMs
    );
    const rows = asArr<Record<string, unknown>>(asObject(json).data);
    const lower = query.toLowerCase();
    let hit: number | null = null;
    for (const row of rows) {
      if (!row || row._id == null || row.is_parent === false) continue;
      if (
        String(row.name || "")
          .trim()
          .toLowerCase() !== lower
      )
        continue;
      hit = Number(row._id);
      break;
    }
    nameCache[cacheKey] = hit;
    if (hit != null) options.onNameMatch?.(box.endpoint);
    return hit;
  } catch (error) {
    if ((error as SdrError)?.status === 404) nameCache[cacheKey] = null;
    return null;
  }
}

async function tpdbResolvePerformer(
  box: StashBox,
  uuid: string,
  nameHint: string | undefined,
  timeoutMs?: number,
  options: BoxListOptions = {}
): Promise<number | null> {
  const id = await tpdbResolveId(box, "performer", uuid, timeoutMs);
  if (id != null) return id;
  if (!nameHint) return null;
  return tpdbNameLookup(box, nameHint, timeoutMs, options);
}

/** A batch of uuids → integer ids, four at a time. */
async function tpdbResolveIds(
  box: StashBox,
  kind: TpdbKind,
  uuids: string[],
  timeoutMs?: number
): Promise<{ ids: number[]; skipped: string[]; byId: Record<number, string> }> {
  const ids: number[] = [];
  const skipped: string[] = [];
  const byId: Record<number, string> = {};

  for (let index = 0; index < uuids.length; index += 4) {
    const chunk = uuids.slice(index, index + 4);
    const resolved = await Promise.all(
      chunk.map((uuid) => tpdbResolveId(box, kind, uuid, timeoutMs))
    );
    resolved.forEach((id, i) => {
      if (id != null) {
        ids.push(id);
        byId[id] = chunk[i] as string;
      } else {
        skipped.push(chunk[i] as string);
      }
    });
  }

  return { ids, skipped, byId };
}

/** One performer's or studio's page. */
async function tpdbIdPage(
  box: StashBox,
  kind: TpdbKind,
  id: string,
  pageNum: number,
  perPage: number,
  direction: string,
  timeoutMs?: number,
  options: BoxListOptions = {}
): Promise<BoxScenePage> {
  const asc = String(direction).toUpperCase() === "ASC";
  const key = `${box.endpoint}|${kind}|${id}`;

  if (kind === "performer" && !asc) {
    // A parent uuid works as a sub-resource and saves the id resolution.
    const directPath =
      `/performers/${encodeURIComponent(id)}/scenes` +
      `?per_page=${perPage}&page=${pageNum}&orderBy=recently_released`;
    let direct: BoxScenePage | null = null;
    try {
      const json = await tpdbGet(box, directPath, timeoutMs);
      lastPage[key] =
        ((asObject(json).meta as Record<string, unknown>)
          ?.last_page as number) || 1;
      direct = tpdbResult(json, false);
    } catch (error) {
      if ((error as SdrError)?.status !== 404) throw error;
      // A site-level or merged record: fall through to resolution.
    }

    if (direct) return direct;

    const intId = await tpdbResolvePerformer(
      box,
      id,
      options.nameHint,
      timeoutMs,
      options
    );
    if (intId == null) {
      return { count: 0, scenes: [], hasMore: false, skipped: [String(id)] };
    }
    const json = await tpdbGet(
      box,
      tpdbBatchPath("performer", [intId], perPage, pageNum, ""),
      timeoutMs
    );
    lastPage[key] =
      ((asObject(json).meta as Record<string, unknown>)?.last_page as number) ||
      1;
    return tpdbResult(json, false);
  }

  const intId = await tpdbResolveId(box, kind, id, timeoutMs);
  if (intId == null) {
    return { count: 0, scenes: [], hasMore: false, skipped: [String(id)] };
  }

  const get = (page: number) =>
    tpdbGet(
      box,
      tpdbPagePaths(kind, [intId], perPage, page, "")[0] as string,
      timeoutMs
    );
  const ownerStudio = kind === "studio" ? id : "";

  if (!asc) {
    const json = await get(pageNum);
    lastPage[key] =
      ((asObject(json).meta as Record<string, unknown>)?.last_page as number) ||
      1;
    return tpdbStampStudio(
      tpdbResult(json, false),
      ownerStudio
    ) as BoxScenePage;
  }

  // ASC is ignored by the REST endpoint: mirror the page number and reverse
  // within the page.
  const cached = lastPage[key];
  const ready = cached
    ? cached
    : await get(1).then((json) => {
        lastPage[key] =
          ((asObject(json).meta as Record<string, unknown>)
            ?.last_page as number) || 1;
        return lastPage[key] as number;
      });
  const target = Math.max(1, ready - pageNum + 1);
  const json = await get(target);
  return tpdbStampStudio(tpdbResult(json, true), ownerStudio) as BoxScenePage;
}

/** A batch of performers'/studios' recent scenes: one query covers them all. */
async function tpdbSinceScenes(
  box: StashBox,
  kind: TpdbKind,
  ids: string[],
  since: string,
  perPage: number,
  timeoutMs?: number,
  options: BoxListOptions = {}
): Promise<BoxScenePage> {
  const resolved =
    kind === "performer" && ids.length === 1 && options.nameHint
      ? await tpdbResolvePerformer(
          box,
          ids[0] as string,
          options.nameHint,
          timeoutMs,
          options
        ).then((id) =>
          id != null
            ? {
                ids: [id],
                skipped: [] as string[],
                byId: {} as Record<number, string>,
              }
            : { ids: [] as number[], skipped: [String(ids[0])], byId: {} }
        )
      : await tpdbResolveIds(box, kind, ids, timeoutMs);

  if (resolved.ids.length === 0) {
    return {
      count: 0,
      scenes: [],
      hasMore: false,
      truncated: false,
      skipped: resolved.skipped,
    };
  }

  const scenes: BoxScene[] = [];
  const seen: Record<string, true> = {};
  let truncated = false;
  const startedAt = Date.now();

  const step = async (page: number): Promise<void> => {
    const pages = await Promise.all(
      tpdbPagePaths(kind, resolved.ids, perPage, page, since).map((path) =>
        tpdbGet(box, path, timeoutMs).then(
          (json) => json,
          () => null
        )
      )
    );

    let reachedOld = false;
    let got = 0;
    let maxLast = 1;

    pages.forEach((json, index) => {
      if (!json) return;
      // A studio query's first level returns sub-sites; a scene's `site` is the
      // sub-site. Grouping by it would split one studio into hundreds.
      const owner =
        kind === "studio" && resolved.byId
          ? (resolved.byId[resolved.ids[index] as number] ?? "")
          : "";
      const rows = asArr<Record<string, unknown>>(asObject(json).data);
      got += rows.length;
      for (const raw of rows) {
        const scene = tpdbScene(raw);
        if (!scene) continue;
        if (since && !(scene.release_date && scene.release_date > since)) {
          reachedOld = true;
          continue;
        }
        if (seen[scene.id]) continue;
        seen[scene.id] = true;
        if (owner && scene.studio) {
          scene.studio = { id: owner, name: scene.studio.name };
        }
        scenes.push(scene);
      }
      const last =
        ((asObject(json).meta as Record<string, unknown>)
          ?.last_page as number) || 1;
      if (last > maxLast) maxLast = last;
    });

    if (!reachedOld && got > 0 && page < maxLast) {
      if (page >= TPDB_MAX_PAGES_BATCH) {
        truncated = true;
        return;
      }
      if (Date.now() - startedAt > TPDB_BATCH_BUDGET_MS) {
        truncated = true;
        return;
      }
      await step(page + 1);
    }
  };

  await step(1);
  scenes.sort((a, b) =>
    String(b.release_date || "").localeCompare(String(a.release_date || ""))
  );

  return {
    count: scenes.length,
    scenes,
    hasMore: false,
    truncated,
    skipped: resolved.skipped,
  };
}

async function tpdbGlobalPage(
  box: StashBox,
  pageNum: number,
  perPage: number,
  timeoutMs?: number
): Promise<BoxScenePage> {
  const query = `/scenes?per_page=${perPage}&page=${pageNum}&orderBy=recently_created`;
  const json = await tpdbGet(box, query, timeoutMs);
  return tpdbResult(json, false);
}

/**
 * A stash-box scene list, from whichever protocol the source speaks.
 *
 * TPDB goes through REST; every other box is the GraphQL query the plugin has
 * always used.
 */
export async function callBoxSceneList(
  box: StashBox,
  input: Record<string, unknown>,
  timeoutMs?: number,
  options: BoxListOptions = {}
): Promise<BoxScenePage | null> {
  if (!isTPDBBox(box)) {
    const data = await callBoxGQL<{ queryScenes?: BoxScenePage }>(
      box.endpoint,
      boxKey(box),
      `query($input:SceneQueryInput!){queryScenes(input:$input){count scenes{${BOX_SCENE_FIELDS}}}` +
        "}",
      { input },
      timeoutMs
    );
    return data?.queryScenes ?? null;
  }

  const pageNum = Number(input.page) || 1;
  const perPage = Math.min(100, Number(input.per_page) || 100);
  const direction = String(input.direction || "DESC").toUpperCase();
  const dateFilter = asObject(input.date);
  const since = dateFilter.value ? String(dateFilter.value) : "";
  const performers = filterIds(input.performers);
  const studios = filterIds(input.studios);

  if (since && (performers.length || studios.length)) {
    return tpdbSinceScenes(
      box,
      performers.length ? "performer" : "studio",
      performers.length ? performers : studios,
      since,
      perPage,
      timeoutMs,
      options
    );
  }
  if (performers.length === 1) {
    return tpdbIdPage(
      box,
      "performer",
      performers[0] as string,
      pageNum,
      perPage,
      direction,
      timeoutMs,
      options
    );
  }
  if (studios.length === 1) {
    return tpdbIdPage(
      box,
      "studio",
      studios[0] as string,
      pageNum,
      perPage,
      direction,
      timeoutMs,
      options
    );
  }
  if (!since && (performers.length || studios.length)) {
    // Unlimited window: go by id, so the result does not degrade into a global
    // page filtered on the client.
    return tpdbSinceScenes(
      box,
      performers.length ? "performer" : "studio",
      performers.length ? performers : studios,
      "",
      perPage,
      timeoutMs,
      options
    );
  }
  return tpdbGlobalPage(box, pageNum, perPage, timeoutMs);
}

/** A stash-box performer list; TPDB's GraphQL leaves gender and images empty. */
export async function callBoxPerformerList(
  box: StashBox,
  input: Record<string, unknown>,
  timeoutMs?: number
): Promise<BoxPerformerPage | null> {
  if (!isTPDBBox(box)) {
    const data = await callBoxGQL<{ queryPerformers?: BoxPerformerPage }>(
      box.endpoint,
      boxKey(box),
      "query($input:PerformerQueryInput!){queryPerformers(input:$input){count performers{id name gender birth_date images{url} scene_count}}}",
      { input },
      timeoutMs
    );
    return data?.queryPerformers ?? null;
  }

  const perPage = Math.min(100, Number(input.per_page) || 24);
  const page = Number(input.page) || 1;
  let query = `/performers?per_page=${perPage}&page=${page}`;
  if (input.q) query += `&q=${encodeURIComponent(String(input.q))}`;

  const json = await tpdbGet(box, query, timeoutMs);
  const source = asObject(json);
  const rows = asArr<Record<string, unknown>>(source.data).map((row) => {
    const extras = asObject(row.extras ?? row.extra);
    const gender = String(extras.gender || "").toUpperCase();
    const image = row.image || row.thumbnail || row.face || "";
    const mappedGender: BoxPerformer["gender"] =
      gender === "FEMALE" ? "FEMALE" : gender === "MALE" ? "MALE" : null;
    return {
      id: row.id as string | number,
      name: String(row.name || ""),
      gender: mappedGender,
      birth_date: (extras.birthday as string) || null,
      images: image ? [{ url: String(image) }] : [],
      scene_count: 0,
    };
  });

  return {
    count: ((asObject(source.meta).total as number) || rows.length) as number,
    performers: rows,
  };
}
