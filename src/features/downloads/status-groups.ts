/**
 * The ten status groups the downloads filter offers.
 *
 * A group is the row's badge, not its raw status: `done` splits by whether
 * the import ran and failed, `imported` splits by conflicts, and the
 * Whisparr side of the wait reads as one "in progress" group.
 */
import type { DownloadGroup } from "@/api/downloads";
import { t } from "@/lib/i18n";

export type { DownloadGroup };

/** The menu's order: live work first, then the outcomes. */
export const DOWNLOAD_GROUPS: readonly DownloadGroup[] = [
  "active",
  "awaiting",
  "completed",
  "conflict",
  "attention",
  "untracked",
  "cancelled",
  "no_release",
  "blocked",
  "error",
];

/** A status token this build does not know still belongs somewhere. */
export function isDownloadGroup(value: string): value is DownloadGroup {
  return (DOWNLOAD_GROUPS as readonly string[]).includes(value);
}

export function groupLabel(group: DownloadGroup): string {
  return t(`dp.dl.group.${group}`);
}
