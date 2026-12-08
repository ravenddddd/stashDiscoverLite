/**
 * The download ledger, as the pages read it.
 *
 * A row is one scene's download: which provider took the torrent, what state
 * it was last seen in, and where it was saved. Rows are written by the push
 * and refreshed by the plugin's heartbeat; the page only ever reads them, so
 * opening the dialog never talks to a downloader.
 */
import { runPluginOp } from "./plugin-op";

/** The colour groups the filter and the row badge share. */
export type DownloadGroup = "active" | "completed" | "attention" | "error";

export type DownloadSort = "date" | "title" | "status";

export type DownloadStatus =
  | "downloading"
  | "done"
  | "importing"
  | "imported"
  | "error"
  | "untracked"
  | "unknown"
  | "waiting_release"
  | "requested"
  | "searching"
  | "import_pending"
  | "blocked"
  | "no_release"
  | "cancelled";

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
  /** A JSON array of entities an otherwise successful import skipped. */
  warnings: string;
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
  /** Whisparr's movie id, and the queue/search it is watching. */
  external_id: string;
  queue_id: string;
  command_id: string;
  /** 0 when the push came from a download-only policy: never imported. */
  import_enabled: number;
  /** Whisparr rows: whether upgrades are still tracked. */
  track_upgrades: number;
  upgraded_at: number;
  /** The release's quality and indexer, once a queue entry names them. */
  quality: string;
  indexer: string;
  /** The catalog scene's title and code, used by the row and its search. */
  scene_title: string;
  scene_code: string;
  /** The badge group the backend assigned; the filter uses the same value. */
  group: DownloadGroup;
  /** Which catch-up steps already ran on the imported scene. */
  metadata_at: number;
  generate_at: number;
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

export interface DownloadPage {
  rows: DownloadRow[];
  total: number;
  counts: Record<DownloadGroup, number>;
  downloaders: string[];
}

/** The page's query: the backend filters, sorts and slices the ledger. */
export interface DownloadQuery {
  q?: string;
  source?: string;
  downloader?: string;
  statuses?: DownloadGroup[];
  sort?: DownloadSort;
  dir?: "asc" | "desc";
  page?: number;
  per?: number;
}

export async function downloadsPage(
  query: DownloadQuery
): Promise<DownloadPage> {
  const result = await runPluginOp<{
    downloads?: DownloadRow[];
    total?: number;
    counts?: Record<string, number>;
    downloaders?: string[];
  }>({
    mode: "store",
    op: "downloads.list",
    payload: {
      q: query.q ?? "",
      source: query.source ?? "",
      downloader: query.downloader ?? "",
      status: query.statuses ?? [],
      sort: query.sort ?? "date",
      dir: query.dir ?? "desc",
      page: query.page ?? 1,
      per: query.per ?? 40,
    },
  });
  return {
    rows: Array.isArray(result?.downloads) ? result.downloads : [],
    total: Number(result?.total) || 0,
    counts: (result?.counts ?? {}) as Record<DownloadGroup, number>,
    downloaders: Array.isArray(result?.downloaders) ? result.downloaders : [],
  };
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
 * Queues a completed row for the plugin's import pass.
 *
 * The import is not a Stash task — the job queue is serial, so a task that
 * waits for the scan it just queued deadlocks. The resident heartbeat does the
 * work; returning here only means the row is queued.
 */
export async function startImport(sceneKey: string): Promise<void> {
  await runPluginOp({
    mode: "store",
    op: "downloads.import_now",
    payload: { scene_key: sceneKey },
  });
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

/** A video under a row's folder, as the manual picker lists it. */
export interface DownloadFile {
  path: string;
  size: number;
  duration: number | null;
}

/**
 * The videos a failed row can pick from.
 *
 * `error` is the importer's reason token ("no files", "not in library", …),
 * not a sentence: the page words it.
 */
export async function listFiles(sceneKey: string): Promise<{
  files: DownloadFile[];
  error: string;
}> {
  const result = await runPluginOp<{
    files?: DownloadFile[];
    error?: string;
  }>({
    mode: "store",
    op: "downloads.files",
    payload: { scene_key: sceneKey },
  });
  return {
    files: Array.isArray(result?.files) ? result.files : [],
    error: String(result?.error || ""),
  };
}

/** Records the reader's file and queues the import for it. */
export async function pickFile(sceneKey: string, path: string): Promise<void> {
  await runPluginOp({
    mode: "store",
    op: "downloads.pick_file",
    payload: { scene_key: sceneKey, path },
  });
}

/** Runs the catch-up import steps on an already imported row. */
export async function refreshRow(
  sceneKey: string,
  steps: { metadata: boolean; generate: boolean }
): Promise<void> {
  await runPluginOp({
    mode: "store",
    op: "downloads.refresh",
    payload: {
      scene_key: sceneKey,
      metadata: steps.metadata,
      generate: steps.generate,
    },
  });
}
