/**
 * The four status groups the downloads filter offers, one per badge colour.
 *
 * A group is the row's colour, not its raw status: the page's badge text stays
 * finer grained (awaiting import, conflict, …), but a filter and the badges it
 * keeps always agree on the colour.
 */
import type { DownloadGroup } from "@/api/downloads";
import { t } from "@/lib/i18n";

export type { DownloadGroup };

/** The menu's order: live work first, then the outcomes. */
export const DOWNLOAD_GROUPS: readonly DownloadGroup[] = [
  "active",
  "completed",
  "attention",
  "error",
];

/** The Stash badge variant each group paints with. */
export const GROUP_VARIANTS: Record<DownloadGroup, string> = {
  active: "info",
  completed: "success",
  attention: "warning",
  error: "danger",
};

/** A status token this build does not know still belongs somewhere. */
export function isDownloadGroup(value: string): value is DownloadGroup {
  return (DOWNLOAD_GROUPS as readonly string[]).includes(value);
}

export function groupLabel(group: DownloadGroup): string {
  return t(`sdl.downloads.status.group.${group}`);
}
