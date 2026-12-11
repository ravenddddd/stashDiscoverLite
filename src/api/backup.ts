/**
 * The plugin database's backup operations.
 *
 * The copy is the plugin's own SQLite file, so putting it back is copying it
 * over `data/sdl.sqlite3`. A copy written to Stash's backup directory is the
 * reader's to keep; a downloaded one is staged under `assets/` and deleted as
 * soon as the browser has started reading it.
 */
import { storeOp } from "./plugin-op";

/** Where Stash's backup directory is, and whether it can be written. */
export interface BackupTarget {
  ok: boolean;
  dir: string;
  /** The failure as a message code, translated by the dialog. */
  code?: string;
  /** An unexpected failure's own text, for a bug report. */
  detail?: string;
}

/** A copy staged for download, under the plugin's `assets/`. */
export interface BackupSnapshot {
  token: string;
  file: string;
  url: string;
  bytes: number;
}

/** A copy written into Stash's backup directory. */
export interface BackupExport {
  file: string;
  path: string;
  bytes: number;
}

export function backupTarget(): Promise<BackupTarget> {
  return storeOp<BackupTarget>("backup.target", {});
}

/** Write a copy into Stash's backup directory. */
export function backupExport(): Promise<BackupExport> {
  return storeOp<BackupExport>("backup.export", {});
}

/** Stage a copy for download; the token names it. */
export function backupPrepare(): Promise<BackupSnapshot> {
  return storeOp<BackupSnapshot>("backup.create", {});
}

/** Delete a staged copy (a closed tab's leftover is swept by the worker). */
export function backupCleanup(token: string): Promise<void> {
  return storeOp("backup.cleanup", { token }).then(() => undefined);
}

/** One snapshot in Stash's backup directory, as the list can describe it. */
export interface BackupFile {
  name: string;
  /** An exported snapshot, or the copy written before an import. */
  kind: "export" | "preimport";
  /** The moment the name carries, milliseconds. */
  at: number;
  bytes: number;
  modified: number;
  /** The file's schema version, when it could be read. */
  schema: number | null;
  importable: boolean;
  /** Why not: a backend token the dialog words. */
  reason: string;
}

export interface BackupList {
  ok: boolean;
  /** Why the directory could not be resolved, as a message code. */
  code?: string;
  detail?: string;
  dir: string;
  files: BackupFile[];
  /** Downloads the ledger is still moving; a restore forgets them. */
  active_downloads: number;
  /** The schema version this build writes; a file above it cannot be taken. */
  host_schema: number;
}

export interface BackupRestore {
  file: string;
  /** The snapshot's version before this build migrated it. */
  schema: number;
  host_schema: number;
  bytes: number;
}

/** The snapshots in Stash's backup directory. */
export function listBackups(): Promise<BackupList> {
  return storeOp<BackupList>("backup.list", {});
}

/** Replace the database with one snapshot; the caller reloads the page. */
export function restoreBackup(
  name: string,
  backupFirst: boolean
): Promise<BackupRestore> {
  return storeOp<BackupRestore>("backup.restore", {
    name,
    backup_first: backupFirst,
  });
}
