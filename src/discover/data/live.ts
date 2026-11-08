/**
 * Refresh what the Discover page is about to show.
 *
 * The page reads its lists on demand, so "refresh" means: drop the stored
 * pages of the streams it shows and let the next read fetch page one again.
 * The subscription feed is different — it is the background task's, and the
 * page only asks for a `Sync` when the due clock says one is owed.
 */
import { catalogStream, runPluginTask, syncStatus } from "@/api/catalog";

async function reset(endpoint: string, stream: string): Promise<boolean> {
  try {
    await catalogStream({ endpoint, stream, offset: 0, limit: 1, reset: true });
    return true;
  } catch {
    // A failed refresh is not a failed page: the store still has what it has.
    return false;
  }
}

/**
 * Refresh the ranking, the newest list and (when due) the feed; returns true
 * when the stored state actually changed, so the caller knows to reload.
 *
 * The ownership mirror is reconciled by the server on every "missing" read
 * (it reads Stash's own scene links), so there is nothing to trigger here.
 */
export async function refreshStreams(endpoint?: string): Promise<boolean> {
  let changed = false;
  if (endpoint) {
    changed = await reset(endpoint, "trend");
    // The subscriptions' window is a local read; the source's newest list is
    // the one that needs a fresh page. Its stream is still called `latest`.
    changed = (await reset(endpoint, "latest")) || changed;
  }
  try {
    const status = await syncStatus();
    if (status?.due) {
      await runPluginTask("Sync");
      changed = true;
    }
  } catch {
    // No store or no task runner: the page still reloads what it has.
  }
  return changed;
}
