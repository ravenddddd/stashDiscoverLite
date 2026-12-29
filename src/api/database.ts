/**
 * The settings page's database section (`db.stats`, `db.maintenance`,
 * `db.clear`).
 *
 * The store is the plugin's own SQLite file; none of these calls touches
 * Stash's database. `clear` and `maintenance` are the only writes, and the
 * page asks for confirmation before each.
 */
import { storeOp } from "./plugin-op";

export interface DatabaseStats {
  file_bytes: number;
  wal_bytes: number;
  page_count: number;
  /** Pages the file holds but does not use: what VACUUM would return. */
  free_bytes: number;
  journal_mode: string;
  quick_check: string[];
  healthy: boolean;
  /** The file's own `PRAGMA user_version`, and the version this code expects. */
  schema_version: number;
  schema_expected: number;
  schema_ok: boolean;
  disk_free_bytes: number;
}

type MaintenanceAction = "vacuum";

interface MaintenanceResult {
  action: MaintenanceAction;
  before_bytes: number;
  after_bytes: number;
  wal_bytes: number;
}

export type ClearTarget = "images" | "shots" | "trailers" | "catalog" | "all";

interface ClearResult {
  what: ClearTarget;
  removed: number;
}

export function readDatabaseStats(force = false): Promise<DatabaseStats> {
  return storeOp<DatabaseStats>("db.stats", force ? { force: true } : {});
}

export function runDatabaseMaintenance(
  action: MaintenanceAction
): Promise<MaintenanceResult> {
  return storeOp<MaintenanceResult>("db.maintenance", { action });
}

export function clearDatabase(input: {
  what: ClearTarget;
  endpoint?: string;
  confirm?: string;
}): Promise<ClearResult> {
  return storeOp<ClearResult>("db.clear", {
    what: input.what,
    endpoint: input.endpoint,
    confirm: input.confirm,
  });
}
