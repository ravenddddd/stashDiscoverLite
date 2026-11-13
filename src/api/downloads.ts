/**
 * The download ledger, as the pages read it.
 *
 * A row is one scene's download: which provider took the torrent, what state
 * it was last seen in, and where it was saved. Rows are written by the push
 * and refreshed by the plugin's heartbeat; the page only ever reads them, so
 * opening the dialog never talks to a downloader.
 */
import { runPluginOp } from "./plugin-op";

export type DownloadStatus =
  | "downloading"
  | "done"
  | "importing"
  | "imported"
  | "error"
  | "untracked"
  | "unknown";

export interface DownloadRow {
  scene_key: string;
  provider: string;
  source: string;
  title: string;
  save_path: string;
  torrent_hash: string;
  torrent_id: string;
  status: DownloadStatus;
  state: string;
  progress: number;
  dlspeed: number;
  eta: number;
  content_path: string;
  error: string;
  added_at: number;
  checked_at: number;
  completed_at: number;
  imported_at: number;
  /** The library scene the import matched and linked; empty until then. */
  local_id: string;
  /** The scene's cover, from the catalog; empty when it is not stored. */
  cover: string;
  /** The cached copy of `cover`, relative to the plugin's assets. */
  cover_local: string;
}

/** What the downloads page asks of the client that holds a torrent. */
export type DownloadAction = "pause" | "resume" | "remove";

/** The catalog's scene key: the store's own identity, lower-cased. */
export function sceneKeyOf(endpoint: string, sceneId: unknown): string {
  const id = String(sceneId ?? "").trim();
  const host = String(endpoint ?? "").trim();
  return host && id ? `${host}:${id}`.toLowerCase() : "";
}

/**
 * The rows for these scenes, or every row when no keys are given.
 *
 * An empty key list is not "no filter": the ledger must answer nothing rather
 * than leak every row into a scene that has no identity.
 */
export async function listDownloads(
  sceneKeys?: string[]
): Promise<DownloadRow[]> {
  const result = await runPluginOp<{ downloads?: DownloadRow[] }>({
    mode: "store",
    op: "downloads.list",
    payload: sceneKeys ? { scene_keys: sceneKeys } : {},
  });
  return Array.isArray(result?.downloads) ? result.downloads : [];
}

/** Stops tracking a scene's download; this also lifts the push lock. */
export async function clearDownload(sceneKey: string): Promise<number> {
  const result = await runPluginOp<{ removed?: number }>({
    mode: "store",
    op: "downloads.clear",
    payload: { scene_key: sceneKey },
  });
  return Number(result?.removed) || 0;
}

/**
 * Pause, resume or remove the torrent on the client that took it.
 *
 * A removal also drops the ledger row (the scene's lock with it); the client
 * may keep the files, which is the caller's `deleteFiles` choice.
 */
export async function downloadAction(
  sceneKey: string,
  action: DownloadAction,
  deleteFiles = false
): Promise<void> {
  await runPluginOp({
    mode: "download_action",
    scene_key: sceneKey,
    action,
    delete_files: deleteFiles,
  });
}
