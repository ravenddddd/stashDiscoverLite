/**
 * The catalog half of the server-side store.
 *
 * The browser owns the box requests (it already has the rate limiter and the
 * 429 handling); Python owns the rows. These wrappers are the seam: a page is
 * fetched with `callBoxSceneList`, mapped by `toCatalogRows`, then upserted.
 */
import { runPluginOp } from "./plugin-op";
import type { BoxScenePage } from "./box-types";
import {
  type CatalogListRow,
  type CatalogSceneRow,
  toCatalogRows,
} from "@/data/catalog-rows";

export interface CatalogQuery {
  endpoint?: string;
  performer?: string;
  studio?: string;
  since?: string;
  missingOnly?: boolean;
  limit?: number;
  offset?: number;
}

export interface CatalogResult {
  count: number;
  /** Card projection; `catalogScene` reads the full row for the modal. */
  scenes: CatalogListRow[];
}

export interface SyncTarget {
  endpoint: string;
  kind: "performer" | "studio" | "recent";
  targetId: string;
  cursorPage?: number;
  status?: string;
}

export interface SyncReport extends SyncTarget {
  cursorPage: number;
  status: "done" | "error" | "partial";
  error?: string;
  pages?: number;
  upserts?: number;
  lastSyncedAt?: number;
  lastFullAt?: number;
  startedAt?: number;
}

export async function catalogUpsert(
  endpoint: string,
  page: BoxScenePage | null | undefined
): Promise<{ upserted: number; known: number; errors: string[] }> {
  return runPluginOp({
    mode: "store",
    op: "catalog.upsert",
    payload: { endpoint, scenes: toCatalogRows(page) },
  });
}

export async function catalogQuery(
  query: CatalogQuery
): Promise<CatalogResult> {
  return runPluginOp({
    mode: "store",
    op: "catalog.query",
    payload: {
      endpoint: query.endpoint,
      performer: query.performer,
      studio: query.studio,
      since: query.since,
      missing_only: query.missingOnly === true,
      limit: query.limit,
      offset: query.offset,
    },
  });
}

/**
 * One catalog row, for opening a scene without asking the box.
 *
 * Null means the scene is not in the catalog (not synced yet, or removed);
 * the caller keeps whatever the card already carries.
 */
export async function catalogScene(
  endpoint: string,
  sceneId: string
): Promise<CatalogSceneRow | null> {
  const result = await runPluginOp<{ scene: CatalogSceneRow | null }>({
    mode: "store",
    op: "catalog.scene",
    payload: { endpoint, scene_id: sceneId },
  });
  return result?.scene ?? null;
}

export interface SceneShots {
  /** The r18.dev JSON endpoint the scene's page URL was mapped to. */
  json_url: string;
  urls: string[];
  status: "ok" | "none" | "nosource" | "error" | "missing";
  fetched_at: number;
  cached: boolean;
  error?: string;
}

/**
 * Screenshot URLs for one scene: the backend rewrites the scene's r18.dev page
 * URL, fetches the JSON through the Stash host's network and caches the result
 * on the scene row.
 */
export async function sceneShots(
  endpoint: string,
  sceneId: string,
  force = false
): Promise<SceneShots> {
  return runPluginOp<SceneShots>({
    mode: "store",
    op: "shots.fetch",
    payload: { endpoint, scene_id: sceneId, force },
  });
}

/** Replace the library snapshot the catalog filters against. */
export async function replaceOwnedKeys(
  keys: readonly string[]
): Promise<{ count: number }> {
  return runPluginOp({
    mode: "store",
    op: "catalog.replace_owned",
    payload: { keys },
  });
}

export async function syncTargets(
  targets: readonly SyncTarget[]
): Promise<{ added: number; total: number }> {
  return runPluginOp({
    mode: "store",
    op: "sync.targets",
    payload: {
      targets: targets.map((target) => ({
        endpoint: target.endpoint,
        kind: target.kind,
        target_id: target.targetId,
      })),
    },
  });
}

export async function syncNext(endpoint?: string): Promise<{
  endpoint: string;
  kind: string;
  target_id: string;
  cursor_page: number;
} | null> {
  const result = await runPluginOp<{
    target: {
      endpoint: string;
      kind: string;
      target_id: string;
      cursor_page: number;
    } | null;
  }>({ mode: "store", op: "sync.next", payload: { endpoint } });
  return result?.target ?? null;
}

export async function syncReport(report: SyncReport): Promise<void> {
  await runPluginOp({
    mode: "store",
    op: "sync.report",
    payload: {
      endpoint: report.endpoint,
      kind: report.kind,
      target_id: report.targetId,
      cursor_page: report.cursorPage,
      last_synced_at: report.lastSyncedAt,
      last_full_at: report.lastFullAt,
      started_at: report.startedAt,
      pages: report.pages,
      upserts: report.upserts,
      status: report.status,
      error: report.error ?? "",
    },
  });
}
