/**
 * The Whisparr integration as the page-side surfaces read it.
 *
 * Two questions live here: whether the integration is ready to act (the
 * settings card's switch and its required choices), and whether a scene can be
 * handed to it at all. Whisparr v3 identifies a scene by its StashDB id, so a
 * JavStash or other-source row is not eligible — the action is not drawn for
 * it, rather than failing after the click.
 */
import { serverText } from "@/api/plugin-op";
import type { WhisparrCheck } from "@/api/whisparr";
import { settingFlag } from "@/config/plugin-settings";
import { settingJson, settingText } from "@/config/settings-registry";
import { t } from "@/lib/i18n";

/** One Whisparr root folder and the path Stash sees it at. */
export interface WhisparrRoot {
  root: string;
  stashPath: string;
}

/** The stored mappings, in order; the first one is the default. */
export function whisparrRoots(
  settings: Record<string, unknown> | null | undefined
): WhisparrRoot[] {
  const raw = settingJson<unknown>(settings, "whisparrRoots");
  if (!Array.isArray(raw)) return [];
  const roots: WhisparrRoot[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const root = String(row.root ?? "").trim();
    const stashPath = String(row.stashPath ?? row.stash_path ?? "").trim();
    if (root || stashPath) roots.push({ root, stashPath });
  }
  return roots;
}

function storedIds(
  settings: Record<string, unknown> | null | undefined,
  key: "whisparrMovieTagIds" | "whisparrTagIds"
): string[] {
  const raw = settingJson<unknown>(settings, key);
  if (!Array.isArray(raw)) return [];
  return raw.map((value) => String(value).trim()).filter(Boolean);
}

/** The tags a pushed movie carries inside Whisparr. */
export function whisparrMovieTagIds(
  settings: Record<string, unknown> | null | undefined
): string[] {
  return storedIds(settings, "whisparrMovieTagIds");
}

/** The Stash tags an import writes, stored beside the import group. */
export function whisparrStashTagIds(
  settings: Record<string, unknown> | null | undefined
): string[] {
  return storedIds(settings, "whisparrTagIds");
}

/** The switch is on and every value the push needs is stored. */
export function whisparrReady(
  settings: Record<string, unknown> | null | undefined
): boolean {
  const url = settingText(settings, "whisparrUrl");
  const key = settingText(settings, "whisparrApiKey");
  const on = settingFlag(settings?.whisparrEnabled, Boolean(url && key));
  const first = whisparrRoots(settings)[0];
  return (
    on &&
    !!url &&
    !!key &&
    !!settingText(settings, "whisparrQualityProfileId") &&
    !!first?.root &&
    !!first.stashPath
  );
}

/**
 * The status badge's tooltip: the last answer's content. While the fields
 * changed it stays empty, like the downloader and indexer dialogs: the badge
 * already says Not tested. One line per label, so the Bootstrap tooltip needs
 * `white-space: pre-line`.
 */
export function whisparrCheckTip(
  check: WhisparrCheck | null,
  stale: boolean
): string {
  if (stale) return "";
  if (!check) return "";
  if (check.state === "ok") {
    return t("sdl.settings.integrations.general.versionTip", {
      name: t("sdl.settings.integrations.whisparr"),
      version: check.version ?? "",
    });
  }
  const reason = [serverText(check.detail), serverText(check.hint)]
    .filter(Boolean)
    .join(" · ");
  return reason
    ? t("sdl.settings.integrations.whisparr.tipReason", { reason })
    : "";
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
