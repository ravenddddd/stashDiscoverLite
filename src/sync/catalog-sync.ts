/**
 * One bounded pass over the sync queue.
 *
 * The browser owns the box requests: `callBoxSceneList` already carries the
 * per-host rate limiter and the 429 handling, and a fetch does not need a
 * Python process per page. The server owns the queue and the rows.
 *
 * A pass processes at most `maxPages` pages. Each page is reported before the
 * next one is picked, so the cursor survives the tab closing; targets rotate
 * (the freshest target goes to the back of the queue), which spreads a long
 * filmography across many passes instead of blocking on it.
 */
import { callBoxSceneList } from "@/api/boxes";
import { prefetchImages } from "@/lib/image-cache";
import type { BoxScenePage } from "@/api/box-types";
import {
  catalogUpsert,
  replaceOwnedKeys,
  syncNext,
  syncReport,
  syncTargets,
} from "@/api/catalog";
import { callGQL } from "@/api/stash";
import { getStashBoxes } from "@/config/boxes";
import { getPluginSettings } from "@/config/settings";
import { isBoxPageOutOfWindow } from "@/data/scenes";
import { recentCutoffDate } from "@/lib/dates";
import { planAfterPage } from "./pages";
import {
  type FollowedRef,
  type LocalEntity,
  type SyncTargetKind,
  buildSyncTargets,
} from "./targets";

const DEFAULT_PER_PAGE = 100;
const DEFAULT_MAX_PAGES = 20;
const OWNED_PAGE_SIZE = 1000;
const FOLLOW_KEY = "SDR:dp:follow.v1";

export interface SyncOptions {
  maxPages?: number;
  perPage?: number;
  /** Restrict the queue to one source. */
  endpoint?: string;
  onProgress?: (progress: SyncProgress) => void;
}

export interface SyncProgress {
  endpoint: string;
  kind: SyncTargetKind;
  targetId: string;
  page: number;
  upserted: number;
  done: boolean;
}

export interface SyncSummary {
  targets: number;
  pages: number;
  upserted: number;
  errors: string[];
}

interface OwnedSceneRow {
  code?: string | null;
  stash_ids?: Array<{
    endpoint?: string | null;
    stash_id?: string | null;
  }> | null;
}

export async function runCatalogSync(
  options: SyncOptions = {}
): Promise<SyncSummary> {
  const perPage = Math.max(1, options.perPage ?? DEFAULT_PER_PAGE);
  const maxPages = Math.max(1, options.maxPages ?? DEFAULT_MAX_PAGES);

  const boxes = await getStashBoxes();
  const boxByEndpoint = new Map(
    boxes.map((box) => [String(box.endpoint).toLowerCase(), box])
  );
  const settings = await getPluginSettings();
  const parsedDays = Number.parseInt(String(settings.recentDays ?? ""), 10);
  const recentDays = Number.isFinite(parsedDays) ? parsedDays : 180;

  const [performers, studios] = await Promise.all([
    loadEntities(
      "query{findPerformers(filter:{per_page:-1}){performers{id stash_ids{endpoint stash_id}}}}",
      "findPerformers",
      "performers"
    ),
    loadEntities(
      "query{findStudios(filter:{per_page:-1}){studios{id stash_ids{endpoint stash_id}}}}",
      "findStudios",
      "studios"
    ),
  ]);
  const targets = buildSyncTargets({
    boxes,
    performers,
    studios,
    followed: readFollowed(),
  });
  const targetState = await syncTargets(targets);
  await replaceOwnedKeys(await loadOwnedKeys());

  const summary: SyncSummary = {
    targets: targetState.total,
    pages: 0,
    upserted: 0,
    errors: [],
  };

  for (let index = 0; index < maxPages; index++) {
    const target = await syncNext(options.endpoint);
    if (!target) break;

    const box = boxByEndpoint.get(String(target.endpoint).toLowerCase());
    if (!box) {
      await syncReport({
        endpoint: target.endpoint,
        kind: target.kind as SyncTargetKind,
        targetId: target.target_id,
        cursorPage: target.cursor_page,
        status: "error",
        error: "source is not configured",
      });
      continue;
    }

    const page = Math.max(1, target.cursor_page || 1);
    let result: BoxScenePage | null = null;
    try {
      result = await callBoxSceneList(
        box,
        buildBoxInput(
          target.kind as SyncTargetKind,
          target.target_id,
          page,
          perPage,
          recentDays
        )
      );
    } catch (error) {
      const message = (error as Error)?.message || String(error);
      summary.errors.push(`${target.kind} ${target.target_id}: ${message}`);
      await syncReport({
        endpoint: target.endpoint,
        kind: target.kind as SyncTargetKind,
        targetId: target.target_id,
        cursorPage: page,
        status: "error",
        error: message,
      });
      continue;
    }

    const scenes = result?.scenes ?? [];
    const upsert = await catalogUpsert(box.endpoint, result);
    summary.upserted += upsert.upserted;
    summary.errors.push(...upsert.errors);

    // Fill the local image cache in parallel with the sync. The render path
    // never waits for or swaps an image: it uses the local file when this has
    // already written one and the source URL otherwise.
    const imageUrls: string[] = [];
    for (const scene of scenes) {
      const cover = scene.images?.[0]?.url;
      if (cover) imageUrls.push(cover);
      for (const entry of scene.performers ?? []) {
        const photo = entry?.performer?.images?.[0]?.url;
        if (photo) imageUrls.push(photo);
      }
      for (const entry of scene.urls ?? []) {
        const icon = entry?.site?.icon;
        if (icon) imageUrls.push(icon);
      }
    }
    prefetchImages(imageUrls);

    const windowDone =
      target.kind === "recent" &&
      isBoxPageOutOfWindow(
        scenes.map((scene) => ({ endpoint: box.endpoint, scene })),
        {
          sortDir: "DESC",
          recentCutoff: recentCutoffDate(recentDays),
          previewCutoff: null,
        }
      );

    const plan = planAfterPage({
      sceneCount: scenes.length,
      knownCount: upsert.known,
      hasMore: result?.hasMore,
      perPage,
      page,
      windowDone,
    });

    const now = Date.now();
    await syncReport({
      endpoint: target.endpoint,
      kind: target.kind as SyncTargetKind,
      targetId: target.target_id,
      cursorPage: plan.nextCursor,
      status: plan.done ? "done" : "partial",
      pages: 1,
      upserts: upsert.upserted,
      lastSyncedAt: now,
      lastFullAt: plan.full ? now : undefined,
    });

    summary.pages += 1;
    options.onProgress?.({
      endpoint: target.endpoint,
      kind: target.kind as SyncTargetKind,
      targetId: target.target_id,
      page,
      upserted: upsert.upserted,
      done: plan.done,
    });
  }

  return summary;
}

function buildBoxInput(
  kind: SyncTargetKind,
  targetId: string,
  page: number,
  perPage: number,
  recentDays: number
): Record<string, unknown> {
  const input: Record<string, unknown> = {
    sort: "DATE",
    direction: "DESC",
    page,
    per_page: perPage,
  };
  if (kind === "recent") {
    const cutoff = recentCutoffDate(recentDays);
    if (cutoff) input.date = { value: cutoff, modifier: "GREATER_THAN" };
    return input;
  }
  input[kind === "studio" ? "studios" : "performers"] = {
    value: [targetId],
    modifier: "INCLUDES",
  };
  return input;
}

async function loadEntities(
  query: string,
  field: string,
  collection: string
): Promise<LocalEntity[]> {
  const data =
    await callGQL<Record<string, Record<string, LocalEntity[]>>>(query);
  return data?.[field]?.[collection] ?? [];
}

function readFollowed(): FollowedRef[] {
  try {
    const raw = localStorage.getItem(FOLLOW_KEY);
    const parsed = raw
      ? (JSON.parse(raw) as {
          performers?: Record<string, { endpoint?: string; stashId?: string }>;
        })
      : null;
    return Object.values(parsed?.performers ?? {}).map((entry) => ({
      endpoint: entry?.endpoint,
      stashId: entry?.stashId,
    }));
  } catch {
    return [];
  }
}

async function loadOwnedKeys(): Promise<string[]> {
  const keys = new Set<string>();
  let page = 1;
  for (;;) {
    const data = await callGQL<{
      findScenes?: { count?: number; scenes?: OwnedSceneRow[] };
    }>(
      "query($f:FindFilterType!){findScenes(filter:$f){count scenes{code stash_ids{endpoint stash_id}}}}",
      { f: { page, per_page: OWNED_PAGE_SIZE } }
    );
    const result = data?.findScenes;
    for (const scene of result?.scenes ?? []) {
      for (const link of scene.stash_ids ?? []) {
        if (link?.endpoint && link.stash_id) {
          keys.add(
            `${String(link.endpoint).toLowerCase()}:${String(link.stash_id).toLowerCase()}`
          );
        }
      }
      if (scene.code) {
        keys.add(`code:${String(scene.code).trim().toLowerCase()}`);
      }
    }
    const count = result?.count ?? 0;
    if (!result || page * OWNED_PAGE_SIZE >= count) break;
    page += 1;
  }
  return [...keys];
}
