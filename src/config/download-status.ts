/**
 * How a download ledger row's status reads.
 *
 * The downloads page and the scene dialog's locked push share these words, so
 * the same row cannot be called two things. Whisparr's own states read the
 * same where they overlap; the rest are the *arr service's half of the wait.
 */
import type { DownloadGroup } from "@/api/downloads";

const STATUS_KEYS: Record<string, string> = {
  downloading: "sdl.downloads.status.downloading",
  done: "sdl.downloads.status.done",
  importing: "sdl.downloads.status.importing",
  imported: "sdl.downloads.status.imported",
  upgrading: "sdl.downloads.status.upgrading",
  untracked: "sdl.downloads.status.untracked",
  unknown: "sdl.downloads.status.unknown",
  error: "sdl.downloads.status.error",
  waiting_release: "sdl.provider.whisparr.status.waitingRelease",
  requested: "sdl.provider.whisparr.status.requested",
  searching: "sdl.provider.whisparr.status.searching",
  import_pending: "sdl.provider.whisparr.status.importPending",
  blocked: "sdl.provider.whisparr.status.blocked",
  no_release: "sdl.provider.whisparr.status.noRelease",
  cancelled: "sdl.provider.whisparr.status.cancelled",
};

/** The catalog key for a stored status; an unknown one reads as unknown. */
export function downloadStatusKey(status: string): string {
  return STATUS_KEYS[status] ?? "sdl.downloads.status.unknown";
}

/** Whether the scene behind a row is in the library (imported, or upgrading). */
export function inLibrary(status: string): boolean {
  return status === "imported" || status === "upgrading";
}

/** Whether the status draws transfer progress. */
export function showsProgress(status: string): boolean {
  return status === "downloading" || status === "upgrading";
}

/** How the scene dialog's locked push draws a row's state. */
export type DownloadMark = "pending" | "done" | "failed";

/**
 * A ledger row's mark on the search results' locked push, from the colour
 * group the backend assigns: an active row still has background work (the
 * spinner), a completed one is in hand (the check), and the two failure
 * groups draw a warning instead of spinning forever.
 */
export function downloadMark(group: DownloadGroup): DownloadMark {
  if (group === "completed") return "done";
  if (group === "attention" || group === "error") return "failed";
  return "pending";
}
