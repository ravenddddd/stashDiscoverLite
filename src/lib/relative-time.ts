/**
 * "2 hours ago", from a duration.
 *
 * One reader for every place the plugin reports how old something is — the
 * settings page's last-sync line and the status note beside each list — so
 * the same age never reads two ways. "Never" and "just now" are catalog
 * strings; everything else goes through the locale's relative-time rules
 * (`Intl.RelativeTimeFormat`, via the i18n helper), so wording and
 * pluralisation follow Stash's language.
 */
import { formatRelativeTime, t } from "./i18n";

export function ageText(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return t("sdl.general.time.never");
  }
  // Floor, never round: "2 h ago" must not mean "two and a half".
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return t("sdl.general.time.justNow");
  if (minutes < 60) return formatRelativeTime(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return formatRelativeTime(-hours, "hour");
  return formatRelativeTime(-Math.floor(hours / 24), "day");
}
