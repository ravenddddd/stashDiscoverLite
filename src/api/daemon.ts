/**
 * The two detached plugin roles: `sync` and `media`.
 *
 * Each is a Stash-spawned process with its own pid and heartbeat; the page
 * never talks to them, only asks the store to start, stop or report one. The
 * sync role starts only when the setting asks; the media role has no switch,
 * because a pushed download's progress and a manual import both need it.
 */
import { storeOp } from "./plugin-op";

/** One process's answer: what it is doing and whether it matches this bundle. */
export interface DaemonStatus {
  role?: string;
  running?: boolean;
  pid?: number | null;
  /** The version the process started with, and the one this bundle carries. */
  version?: string;
  plugin_version?: string;
  /** False when the running process is an older build than this page. */
  version_matches?: boolean;
  heartbeat_at?: number;
  heartbeat_age_ms?: number | null;
  started_at?: unknown;
  /** The tail of its log, only while it is alive. */
  log_tail?: string;
}

export type DaemonAction = "start" | "stop" | "ensure" | "status";

/** The subscription-sync role (`syncEnabled` gates `ensure`). */
export function syncDaemon(action: DaemonAction): Promise<DaemonStatus> {
  return storeOp<DaemonStatus>("sync.daemon", { action });
}

/** The media role: polling, imports, the cache sweeps. */
export function mediaDaemon(action: DaemonAction): Promise<DaemonStatus> {
  return storeOp<DaemonStatus>("media.daemon", { action });
}
