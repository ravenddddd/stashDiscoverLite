/**
 * The two scan actions a source list offers, in one place.
 *
 * The injected tab and the entity pages' discover tab draw the same menu:
 * "new releases" is the TTL head walk asked for now, "full filmography" is the
 * queued `Scan` task. Both answer with a toast and finish by re-reading the
 * list, so the two surfaces cannot word or time them differently.
 */
import { catalogLatest } from "@/api/catalog";
import { runPluginTask, scanScope, waitPluginTask } from "@/api/tasks";
import type { EntityKind } from "@/data/entity-kind";
import { entityStream } from "@/data/entity-works";
import { t } from "@/lib/i18n";
import { toast } from "@/ui/toast";

/** The source list one menu acts on. */
export interface ScanTarget {
  endpoint: string;
  entityType: EntityKind;
  stashIds: string[];
}

/**
 * "New releases": the TTL refresh, asked for now.
 *
 * The backend clears the stream's clock and walks the head until a page holds
 * a row the store already knows, so a quiet day costs one source request.
 * Unlike `Scan` — a queued task over the whole filmography — this answers on
 * the spot, and `reload` restarts the list at page 1: new rows land at the
 * head, which is where a reader who just asked looks. A full scan holding the
 * stream's lock is answered by the backend rather than queued behind, and
 * says so.
 */
export async function scanSourceLatest(
  target: ScanTarget,
  reload: () => Promise<void> | void
): Promise<void> {
  const subject = t("sdl.discoverTab.scan.latest");
  try {
    toast(t("sdl.discoverTab.scan.started", { scan: subject }));
    const result = await catalogLatest({
      endpoint: target.endpoint,
      stream: entityStream(target.entityType, target.stashIds),
    });
    if (!result?.ok) {
      toast(t("sdl.discoverTab.scan.locked"));
      return;
    }
    toast(
      t("sdl.discoverTab.scan.done", {
        scan: subject,
        added: result.added,
      })
    );
    await reload();
  } catch (error) {
    toast(String((error as Error)?.message ?? error), { variant: "danger" });
  }
}

/** "Full filmography": the queued `Scan` task, with its progress in Stash. */
export async function scanSourceFull(target: ScanTarget): Promise<void> {
  const subject = t("sdl.discoverTab.scan.full");
  try {
    const jobId = await runPluginTask("Scan", {
      scope: scanScope(target.endpoint, target.entityType, target.stashIds),
    });
    if (!jobId) {
      toast(
        t("sdl.general.failed", {
          subject,
          message: t("sdl.discoverTab.scan.failedReason"),
        }),
        { variant: "danger" }
      );
      return;
    }
    toast(t("sdl.discoverTab.scan.started", { scan: subject }));
    const outcome = await waitPluginTask(jobId);
    if (outcome.outcome !== "finished") {
      toast(
        t("sdl.general.failed", {
          subject,
          message: outcome.error || t("sdl.discoverTab.scan.failedReason"),
        }),
        { variant: "danger" }
      );
      return;
    }
    toast(t("sdl.discoverTab.scan.done", { scan: subject }));
  } catch (error) {
    toast(String((error as Error)?.message ?? error), { variant: "danger" });
  }
}
