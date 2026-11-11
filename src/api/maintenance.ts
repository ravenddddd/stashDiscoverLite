/**
 * The settings page's database section (`db.stats`, `db.maintenance`,
 * `db.clear`).
 *
 * The store is the plugin's own SQLite file; none of these calls touches
 * Stash's database. `clear` and `maintenance` are the only writes, and the
 * page asks for confirmation before each.
 */
import { runPluginOp } from "./plugin-op";

export interface DatabaseStats {
  file_bytes: number;
  wal_bytes: number;
  page_count: number;
  /** Pages the file holds but does not use: what VACUUM would return. */
  free_bytes: number;
  journal_mode: string;
  quick_check: string[];
  healthy: boolean;
  schema_version: number;
  disk_free_bytes: number;
}

export type MaintenanceAction = "vacuum";

export interface MaintenanceResult {
  action: MaintenanceAction;
  before_bytes: number;
  after_bytes: number;
  wal_bytes: number;
}

export type ClearTarget = "requests" | "images" | "catalog" | "all";

export interface ClearResult {
  what: ClearTarget;
  removed: number;
}

export function readDatabaseStats(): Promise<DatabaseStats> {
  return runPluginOp<DatabaseStats>({
    mode: "store",
    op: "db.stats",
    payload: {},
  });
}

export function runDatabaseMaintenance(
  action: MaintenanceAction
): Promise<MaintenanceResult> {
  return runPluginOp<MaintenanceResult>({
    mode: "store",
    op: "db.maintenance",
    payload: { action },
  });
}

export function clearDatabase(input: {
  what: ClearTarget;
  endpoint?: string;
  confirm?: string;
}): Promise<ClearResult> {
  return runPluginOp<ClearResult>({
    mode: "store",
    op: "db.clear",
    payload: {
      what: input.what,
      endpoint: input.endpoint,
      confirm: input.confirm,
    },
  });
}
