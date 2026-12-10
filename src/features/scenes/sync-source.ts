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
    const prefix = endpoint
      ? "recent:" + endpoint.trim().toLowerCase() + ":"
      : "recent:";
    if (!status.keys.some((key) => key.startsWith(prefix))) {
      toast(t("sdl.scenes.sync.empty"));
      return false;
    }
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
    toast(t("sdl.scenes.sync.done"));
    return true;
  } catch (error) {
    toast(String((error as Error)?.message ?? error), { variant: "danger" });
    return false;
  }
}
