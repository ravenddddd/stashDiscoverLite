/**
 * The subscribed feed's manual refresh: `Sync` now, then the list re-reads.
 *
 * The pass is forced (the reader asked) and still walks the configured
 * window; the task runs on Stash's job queue like the settings page's own
 * "Sync now". A pass that finds nothing to walk says so instead of a "done"
 * the reader would read as "new rows".
 */
import { runPluginTask, syncStatus, waitPluginTask } from "@/api/tasks";
import { t } from "@/lib/i18n";
import { toast } from "@/ui/toast";

/** Queue one forced pass; `endpoint` names a source, null every source. */
export async function refreshSubscriptions(
  endpoint: string | null
): Promise<boolean> {
  const subject = t("sdl.scenes.sync.title");
  try {
    const status = await syncStatus();
    // The clocks are `recent:<endpoint>:<kind>` and `failed:<endpoint>:<kind>`;
    // a group that has only ever failed keeps the second and no first, so
    // both count as a subscription worth retrying.
    const source = endpoint ? endpoint.trim().toLowerCase() + ":" : "";
    const ours = (key: string): boolean =>
      !source || key.replace(/^(recent|failed):/, "").startsWith(source);
    const clocks = [...status.keys, ...(status.failed_keys ?? [])];
    if (!clocks.some(ours)) {
      toast(t("sdl.scenes.sync.empty"));
      return false;
    }
    // Failures that were already on the clocks are not this pass's doing.
    const before = new Set(status.failed_keys ?? []);
    const jobId = await runPluginTask("Sync", {
      force: true,
      ...(endpoint ? { endpoint } : {}),
    });
    if (!jobId) {
      toast(
        t("sdl.general.failed", {
          subject,
          message: t("sdl.scenes.sync.failedReason"),
        }),
        { variant: "danger" }
      );
      return false;
    }
    toast(t("sdl.scenes.sync.started"));
    const outcome = await waitPluginTask(jobId);
    if (outcome.outcome !== "finished") {
      toast(
        t("sdl.general.failed", {
          subject,
          message: outcome.error || t("sdl.scenes.sync.failedReason"),
        }),
        { variant: "danger" }
      );
      return false;
    }
    // The job queue does not hand back the task's result, so the failed
    // groups are read from the clocks the pass just rewrote: count only the
    // keys that were not failed before, so a source this pass never reached
    // cannot be reported as newly failed.
    let failed = 0;
    try {
      const after = await syncStatus();
      failed = (after.failed_keys ?? []).filter(
        (key) => ours(key) && !before.has(key)
      ).length;
    } catch {
      // The pass itself finished; an unread clock is not a failed refresh.
    }
    if (failed) {
      toast(t("sdl.scenes.sync.doneFailed", { n: failed }));
    } else {
      toast(t("sdl.scenes.sync.done"));
    }
    return true;
  } catch (error) {
    toast(String((error as Error)?.message ?? error), { variant: "danger" });
    return false;
  }
}
