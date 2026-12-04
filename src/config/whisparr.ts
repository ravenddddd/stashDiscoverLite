/**
 * The Whisparr integration as the page-side surfaces read it.
 *
 * Two questions live here: whether the integration is ready to act (the
 * settings card's switch and its required choices), and whether a scene can be
 * handed to it at all. Whisparr v3 identifies a scene by its StashDB id, so a
 * JavStash or other-source row is not eligible — the action is not drawn for
 * it, rather than failing after the click.
 */
import { settingFlag } from "@/config/plugin-settings";
import { settingText } from "@/config/settings-registry";
import { t } from "@/lib/i18n";

/** The switch is on and every value the push needs is stored. */
export function whisparrReady(
  settings: Record<string, unknown> | null | undefined
): boolean {
  const url = settingText(settings, "whisparrUrl");
  const key = settingText(settings, "whisparrApiKey");
  const on = settingFlag(settings?.whisparrEnabled, Boolean(url && key));
  return (
    on &&
    !!url &&
    !!key &&
    !!settingText(settings, "whisparrQualityProfileId") &&
    !!settingText(settings, "whisparrRootFolder") &&
    !!settingText(settings, "whisparrStashPath")
  );
}

/** Whisparr v3's scene id is a StashDB id; nothing else is eligible. */
export function isStashDbScene(endpoint: string): boolean {
  try {
    return (
      (new URL(String(endpoint)).hostname || "").toLowerCase() === "stashdb.org"
    );
  } catch {
    return false;
  }
}

/** How an internal ledger status reads on a button or a row. */
const STATUS_LABELS: Record<string, string> = {
  waiting_release: "dp.whisparr.waitingRelease",
  requested: "dp.whisparr.requested",
  searching: "dp.whisparr.searching",
  downloading: "dp.whisparr.downloading",
  import_pending: "dp.whisparr.importPending",
  blocked: "dp.whisparr.blocked",
  importing: "dp.whisparr.importing",
  imported: "dp.whisparr.imported",
  no_release: "dp.whisparr.noRelease",
  cancelled: "dp.whisparr.cancelled",
  error: "dp.whisparr.failed",
};

export function whisparrStatusLabel(status: string): string {
  const key = STATUS_LABELS[status];
  return key ? t(key) : status;
}

/** The service's root, for a link to a movie page. */
export function whisparrBaseUrl(
  settings: Record<string, unknown> | null | undefined
): string {
  return settingText(settings, "whisparrUrl")
    .replace(/\/+$/, "")
    .replace(/\/api\/v3$/i, "");
}
