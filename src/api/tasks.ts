/**
 * Stash's plugin jobs and the sync clock.
 *
 * A task is queued through `runPluginTask` and lives in Stash's JobManager:
 * the page's only handle is the job id, and progress and cancel are Stash's.
 * `sync.status` is the due check a page opens with.
 */
import { PLUGIN_ID } from "@/constants";
import { storeOp } from "./plugin-op";
import { callGQL } from "./stash";
import { uniqueIds } from "@/lib/lists";

export interface SyncStatus {
  /** The subscription feed is older than its window. */
  due: boolean;
  /** The last pass (or the oldest group's clock), 0 when nothing has run. */
  at: number;
  age_ms: number | null;
  keys: string[];
  /** Groups that have failed at least once (their `failed:` clocks). */
  failed_keys?: string[];
  /** The stored summary of the last pass. */
  summary?: {
    at?: number;
    groups?: number;
    /** Groups the pass tried, including the failed ones. */
    attempted?: number;
    /** Groups that failed; `partial` is how many of those wrote rows. */
    failed?: number;
    partial?: number;
    pages?: number;
    rows?: number;
  };
}

/** The page-open due check (`syncEnabled` only governs the heartbeat). */
export async function syncStatus(): Promise<SyncStatus> {
  return storeOp<SyncStatus>("sync.status", {});
}

/**
 * Queue a Stash plugin task. The work, its progress and its cancel button are
 * all Stash's (`runPluginTask` → JobManager).
 */
export async function runPluginTask(
  task: "Sync" | "Scan" | "Trailer" | "ClearFields",
  args: Record<string, unknown> = {}
): Promise<string | null> {
  const data = await callGQL<{ runPluginTask: string }>(
    "mutation($id:ID!,$t:String,$m:Map){runPluginTask(plugin_id:$id,task_name:$t,args_map:$m)}",
    { id: PLUGIN_ID, t: task, m: args }
  );
  return data?.runPluginTask ?? null;
}

/** What one job of Stash's queue says about itself. */
interface PluginJob {
  status?: string;
  error?: string;
}

async function findPluginJob(id: string): Promise<PluginJob | null> {
  const data = await callGQL<{ findJob?: PluginJob | null }>(
    "query($id:ID!){findJob(input:{id:$id}){status error}}",
    { id }
  );
  return data?.findJob ?? null;
}

interface PluginTaskOutcome {
  outcome: "finished" | "failed" | "cancelled" | "lost";
  error: string;
}

/**
 * Wait for a queued plugin task to leave Stash's queue.
 *
 * The task is Stash's, not the page's: the only handle is the job id
 * `runPluginTask` answered with. A job Stash no longer knows is "lost" (an
 * evicted or restarted queue), not a success.
 */
export async function waitPluginTask(
  jobId: string,
  pollMs = 2000
): Promise<PluginTaskOutcome> {
  let misses = 0;
  for (;;) {
    let job: PluginJob | null = null;
    let answered = false;
    try {
      job = await findPluginJob(jobId);
      answered = true;
      misses = 0;
    } catch {
      misses += 1;
    }
    const status = String(job?.status ?? "").toUpperCase();
    if (status === "FINISHED") return { outcome: "finished", error: "" };
    if (status === "FAILED") {
      return { outcome: "failed", error: String(job?.error ?? "") };
    }
    if (status === "CANCELLED") return { outcome: "cancelled", error: "" };
    if (answered && job === null) return { outcome: "lost", error: "" };
    if (misses > 5) return { outcome: "lost", error: "" };
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

/** The scope string `Scan` expects for one entity (all its ids, sorted). */
export function scanScope(
  endpoint: string,
  entityType: "performer" | "studio" | "tag",
  stashIds: readonly string[]
): string {
  const ids = uniqueIds(stashIds, { sorted: true });
  return `entity:${endpoint}|${entityType}|${ids.join(",")}`;
}
