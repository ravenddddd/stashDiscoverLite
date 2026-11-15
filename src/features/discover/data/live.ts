/**
 * Refreshing what the Discover page is about to show.
 *
 * `syncIfDue` is the reader's background work: the subscription feed is the
 * `Sync` task's, and the page only asks for it when the due clock says one is
 * owed. It runs on mount.
 *
 * The ownership mirror is reconciled by the server on every "missing" read
 * (it reads Stash's own scene links), so there is nothing to trigger here.
 */
import { runPluginTask, syncStatus } from "@/api/catalog";

/**
 * The subscription feed's own clock: run `Sync` when it is due.
 *
 * Returns true when the task was started, so the caller knows the feed it is
 * about to draw is about to be replaced.
 */
export async function syncIfDue(): Promise<boolean> {
  try {
    const status = await syncStatus();
    if (!status?.due) return false;
    await runPluginTask("Sync");
    return true;
  } catch {
    // No store or no task runner: the page still draws what it has.
    return false;
  }
}
