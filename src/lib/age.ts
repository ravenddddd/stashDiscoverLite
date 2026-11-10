/**
 * "2 hours ago", from a duration.
 *
 * One reader for every place the plugin reports how old something is — the
 * settings page's last-sync line, the status note beside each list, and the
 * Discover header's "updated …" — so the same age never reads two ways. The
 * catalog keys live under `dp.sync`; a caller that needs its own verb adds
 * the word, not a second formatter (the header uses `dp.shell.updated`).
 */
import { t } from "./i18n";

export function ageText(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return t("dp.sync.never");
  }
  // Floor, never round: "2 h ago" must not mean "two and a half".
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return t("dp.sync.justNow");
  if (minutes < 60) return t("dp.sync.minutesAgo", { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("dp.sync.hoursAgo", { n: hours });
  return t("dp.sync.daysAgo", { n: Math.floor(hours / 24) });
}
