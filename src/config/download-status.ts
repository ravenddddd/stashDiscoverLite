/**
 * How a download ledger row's status reads.
 *
 * The downloads page and the scene dialog's locked push share these words, so
 * the same row cannot be called two things. Whisparr's own states read the
 * same where they overlap; the rest are the *arr service's half of the wait.
 */
const STATUS_KEYS: Record<string, string> = {
  downloading: "sdl.downloads.status.downloading",
  done: "sdl.downloads.status.done",
  importing: "sdl.downloads.status.importing",
  imported: "sdl.downloads.status.imported",
  untracked: "sdl.downloads.status.untracked",
  unknown: "sdl.downloads.status.unknown",
  error: "sdl.downloads.status.error",
  waiting_release: "dp.whisparr.waitingRelease",
  requested: "dp.whisparr.requested",
  searching: "dp.whisparr.searching",
  import_pending: "dp.whisparr.importPending",
  blocked: "dp.whisparr.blocked",
  no_release: "dp.whisparr.noRelease",
  cancelled: "dp.whisparr.cancelled",
};

/** The catalog key for a stored status; an unknown one reads as unknown. */
export function downloadStatusKey(status: string): string {
  return STATUS_KEYS[status] ?? "sdl.downloads.status.unknown";
}

/** A download or import that is still running (the row's button spins). */
export function isActiveDownload(status: string): boolean {
  return status === "downloading" || status === "importing";
}
