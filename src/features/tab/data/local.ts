/**
 * What the local library holds, as the tab needs it.
 *
 * Three things live here: the entity behind the tab (performer or studio), the
 * keys of every owned scene, and the performer index the import dialog plans
 * against. Every function reads Stash and never writes except through the
 * explicit `executePerformerPlan`.
 */
import { callGQL } from "@/api/stash";
import {
  buildPerformerIndex,
  indexRemember,
  planPerformerList,
} from "@/data/performer-index";
import { mergeStashIds } from "@/data/performer-fields";
import type {
  BoxPerformerCandidate,
  LocalPerformerRecord,
  PerformerIndex,
  PerformerPlan,
  RawLocalPerformer,
  StashIdLink,
} from "@/data/performer-types";
import { t } from "@/lib/i18n";

/** The performer or studio the tab belongs to (both carry name + stash_ids). */
export interface LocalEntity {
  id?: string;
  name?: string;
  stash_ids?: StashIdLink[];
}

const PERFORMER_FIELDS = "id name stash_ids { endpoint stash_id }";

export async function loadLocalPerformer(
  performerId: string
): Promise<LocalEntity | null> {
  const data = await callGQL<{ findPerformer?: LocalEntity | null }>(
    `query($id:ID!){findPerformer(id:$id){${PERFORMER_FIELDS}}}`,
    { id: performerId }
  );
  return data.findPerformer ?? null;
}

/** A local performer with the fields the link/overwrite actions compare. */
export interface LocalPerformerFull {
  id: string;
  name?: string | null;
  image_path?: string | null;
  alias_list?: string[] | null;
  urls?: string[] | null;
  stash_ids?: StashIdLink[];
  gender?: unknown;
  country?: unknown;
  birthdate?: unknown;
  death_date?: unknown;
  height_cm?: unknown;
  measurements?: unknown;
  career_length?: unknown;
  ethnicity?: unknown;
  hair_color?: unknown;
  eye_color?: unknown;
  tattoos?: unknown;
  piercings?: unknown;
}

const LOCAL_PERF_FIELDS =
  "id name stash_ids { endpoint stash_id } alias_list urls image_path gender " +
  "country birthdate death_date height_cm measurements career_length " +
  "ethnicity hair_color eye_color tattoos piercings";

export const PERF_UPDATE_MUTATION =
  "mutation($input:PerformerUpdateInput!){performerUpdate(input:$input){id}}";

export async function loadLocalPerformerFull(
  id: string
): Promise<LocalPerformerFull | null> {
  const data = await callGQL<{ findPerformer?: LocalPerformerFull | null }>(
    `query($id:ID!){findPerformer(id:$id){${LOCAL_PERF_FIELDS}}}`,
    { id }
  );
  return data.findPerformer ?? null;
}

/** A local performer keeps its image unless `image_path` says it is a default. */
export function hasCustomImage(
  performer: { image_path?: string | null } | null | undefined
): boolean {
  const path = performer?.image_path ?? "";
  return !!path && !path.includes("default=true");
}

/** The studio tab reuses the performer query shape: name + stash_ids. */
export async function loadLocalStudio(
  studioId: string
): Promise<LocalEntity | null> {
  const data = await callGQL<{ findStudio?: LocalEntity | null }>(
    "query($id:ID!){findStudio(id:$id){id name stash_ids{endpoint stash_id}}}",
    { id: studioId }
  );
  return data.findStudio ?? null;
}

interface SceneKeyRow {
  code?: string | null;
  stash_ids?: StashIdLink[] | null;
}

/**
 * Every owned scene key: `endpoint:stash_id` plus `code:`. Performers pass
 * `{performers:{...}}`, studios `{studios:{...}}`.
 */
export async function loadLocalSceneKeys(
  sceneFilter: Record<string, unknown>
): Promise<Record<string, boolean>> {
  const keys: Record<string, boolean> = {};
  const perPage = 200;
  let page = 1;

  for (;;) {
    const data = await callGQL<{
      findScenes?: { count?: number; scenes?: SceneKeyRow[] };
    }>(
      "query($f:FindFilterType!,$sf:SceneFilterType!){findScenes(filter:$f,scene_filter:$sf){count scenes{id code stash_ids{endpoint stash_id}}}}",
      {
        f: { page, per_page: perPage },
        sf: sceneFilter,
      }
    );
    const result = data.findScenes ?? {};
    for (const scene of result.scenes ?? []) {
      for (const link of scene.stash_ids ?? []) {
        if (link.endpoint && link.stash_id) {
          keys[
            `${link.endpoint.toLowerCase()}:${String(link.stash_id).toLowerCase()}`
          ] = true;
        }
      }
      if (scene.code) {
        keys[`code:${String(scene.code).trim().toLowerCase()}`] = true;
      }
    }
    if (page * perPage >= (result.count ?? 0)) break;
    page++;
  }
  return keys;
}

export async function buildLocalPerformerStashIdMap(
  endpoint: string
): Promise<Record<string, LocalPerformerRecord>> {
  const index = await buildLocalPerformerIndex(endpoint);
  return index.byStashId;
}

// ─── The performer index (60s cache, one request) ─────────────────────────
// The cache is keyed by endpoint and expires; the index itself is built by
// data/performer-index.ts from the **untrimmed** performer list, because the
// name/alias steps exist precisely for performers without this source's id.
const PERF_INDEX_TTL = 60 * 1000;
const performerIndexCache: Record<string, PerformerIndex> = {};

export async function buildLocalPerformerIndex(
  endpoint: string
): Promise<PerformerIndex> {
  const key = String(endpoint || "").toLowerCase();
  const cached = performerIndexCache[key];
  if (cached && Date.now() - cached.at < PERF_INDEX_TTL) return cached;

  const data = await callGQL<{
    findPerformers?: { performers?: RawLocalPerformer[] };
  }>(
    "query{findPerformers(filter:{per_page:-1}){performers{id name image_path alias_list stash_ids{endpoint stash_id}}}}"
  );
  const index = buildPerformerIndex(
    key,
    data.findPerformers?.performers ?? [],
    Date.now()
  );
  performerIndexCache[key] = index;
  return index;
}

export async function planPerformers(
  endpoint: string,
  list: readonly BoxPerformerCandidate[]
): Promise<{ idx: PerformerIndex; plan: PerformerPlan[] }> {
  const index = await buildLocalPerformerIndex(endpoint);
  return { idx: index, plan: planPerformerList(endpoint, list, index) };
}

export interface PerformerPlanResult {
  ids: string[];
  linked: number;
  created: number;
  ambiguous: number;
  failed: number;
  skipped: number;
}

/**
 * Runs a plan: link first, create second.
 *
 * `performerUpdate` replaces the whole `stash_ids` array, so the existing
 * entries are merged in — otherwise every other source's id would be lost.
 * Execution is serial: two concurrent creates for the same person make two
 * records.
 */
export async function executePerformerPlan(
  endpoint: string,
  index: PerformerIndex,
  plan: PerformerPlan[],
  memo: Record<string, string> | null,
  mode: "all" | "existing"
): Promise<PerformerPlanResult> {
  const key = String(endpoint || "").toLowerCase();
  const allowCreate = mode !== "existing";
  const out: PerformerPlanResult = {
    ids: [],
    linked: 0,
    created: 0,
    ambiguous: 0,
    failed: 0,
    skipped: 0,
  };

  const memoKey = (boxId: string) => `${key}:${String(boxId).toLowerCase()}`;
  const remember = (boxId: string, id: string) => {
    if (memo) memo[memoKey(boxId)] = id;
  };

  async function linkOne(entry: PerformerPlan): Promise<void> {
    const record = entry.rec as LocalPerformerRecord;
    const merged = mergeStashIds(record.stash_ids, endpoint, entry.boxId);
    await callGQL(
      "mutation($input:PerformerUpdateInput!){performerUpdate(input:$input){id}}",
      { input: { id: record.id, stash_ids: merged } }
    );
    record.stash_ids = merged;
    indexRemember(index, record, endpoint, entry.boxId);
    remember(entry.boxId, record.id);
    out.ids.push(record.id);
    out.linked++;
  }

  async function createOne(entry: PerformerPlan): Promise<void> {
    const name = entry.name || t("tab.performer.unknown");
    const stashIds = [{ endpoint, stash_id: String(entry.boxId) }];
    const data = await callGQL<{ performerCreate?: { id?: string } | null }>(
      "mutation($input:PerformerCreateInput!){performerCreate(input:$input){id}}",
      { input: { name, stash_ids: stashIds } }
    );
    const id = data.performerCreate?.id;
    if (!id) {
      out.failed++;
      return;
    }
    indexRemember(
      index,
      { id, name, stash_ids: stashIds, aliases: [] },
      endpoint,
      entry.boxId
    );
    remember(entry.boxId, id);
    out.ids.push(id);
    out.created++;
    if (entry.how === "ambiguous") out.ambiguous++;
  }

  for (const entry of plan) {
    // The same performer can appear several times in one batch.
    const seen = memo?.[memoKey(entry.boxId)];
    if (seen) {
      out.ids.push(seen);
      continue;
    }
    if (entry.how === "id" && entry.rec) {
      out.ids.push(entry.rec.id);
      continue;
    }
    if (entry.how === "name" || entry.how === "alias") {
      try {
        await linkOne(entry);
      } catch (error) {
        console.warn(
          "[SDR] link performer failed, falling back to create:",
          (error as Error | null)?.message
        );
        if (!allowCreate) {
          out.skipped++;
          continue;
        }
        try {
          await createOne({
            boxId: entry.boxId,
            name: entry.name,
            how: "new",
            rec: null,
          });
        } catch {
          out.failed++;
        }
      }
      continue;
    }
    // "Existing only": anything that could not be identified is skipped.
    if (!allowCreate) {
      out.skipped++;
      continue;
    }
    try {
      await createOne(entry);
    } catch {
      out.failed++;
    }
  }

  return out;
}

export interface StudioIndex {
  byStashId: Record<string, string>;
  byName: Record<string, string>;
}

let studioIndexCache: StudioIndex | null = null;

/**
 * One full read of the studios, for the import dialog's "match or create"
 * preview. Querying by name cannot answer "not found", so the whole list is
 * cheaper than a guess.
 */
export async function loadStudioIndex(): Promise<StudioIndex> {
  if (studioIndexCache) return studioIndexCache;
  try {
    const data = await callGQL<{
      findStudios?: {
        studios?: Array<{
          id?: string;
          name?: string;
          stash_ids?: StashIdLink[] | null;
        }>;
      };
    }>(
      "query{findStudios(filter:{per_page:-1}){studios{id name stash_ids{endpoint stash_id}}}}"
    );
    const index: StudioIndex = { byStashId: {}, byName: {} };
    for (const studio of data.findStudios?.studios ?? []) {
      if (!studio?.id) continue;
      for (const link of studio.stash_ids ?? []) {
        if (link?.stash_id && link.endpoint) {
          index.byStashId[
            `${String(link.endpoint).toLowerCase()}:${String(link.stash_id).toLowerCase()}`
          ] = studio.id;
        }
      }
      if (studio.name)
        index.byName[String(studio.name).toLowerCase()] = studio.id;
    }
    studioIndexCache = index;
    return index;
  } catch {
    return { byStashId: {}, byName: {} };
  }
}
