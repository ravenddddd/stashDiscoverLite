/**
 * Refreshing what the Discover page is about to show.
 *
 * Two different things live here, and they answer to different clocks:
 *
 * - `syncIfDue` is the reader's background work: the subscription feed is the
 *   `Sync` task's, and the page only asks for it when the due clock says one
 *   is owed. It runs on mount.
 * - `refreshStreams` is the force: it drops the stored pages of the two view
 *   streams so the next read fetches page one again. Nothing calls it yet —
 *   the refresh button's meaning is still being decided (doc/todo.md #24) —
 *   so the TTL is the only thing rewriting a stale list for now.
 *
 * The ownership mirror is reconciled by the server on every "missing" read
 * (it reads Stash's own scene links), so there is nothing to trigger here.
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
 * The force: drop the ranking's and the newest list's stored pages, so their
 * next read starts over from the source's head. Returns whether the stored
 * state actually changed, so a caller knows to reload.
 *
 * Not wired to any control yet — see the module comment.
 */
export async function refreshStreams(endpoint?: string): Promise<boolean> {
  if (!endpoint) return false;
  const ranking = await reset(endpoint, "trend");
  // The subscriptions' window is a local read; the source's newest list is
  // the one that needs a fresh page. Its stream is still called `latest`.
  const newest = await reset(endpoint, "latest");
  return ranking || newest;
}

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
