/**
 * The Whisparr provider as the page-side surfaces read it.
 *
 * Two questions live here: whether the provider is ready to act (the
 * settings card's switch and its required choices), and whether a scene can be
 * handed to it at all. Whisparr v3 identifies a scene by its StashDB id, so a
 * JavStash or other-source row is not eligible — the action is not drawn for
 * it, rather than failing after the click.
 */
import { serverText } from "@/lib/plugin-error";
import type { WhisparrCheck } from "@/api/whisparr";
import { settingFlag } from "@/config/plugin-settings";
import { settingJson, settingText } from "@/config/settings-registry";
import { t } from "@/lib/i18n";

/** One Whisparr root folder and the path Stash sees it at. */
export interface WhisparrRoot {
  root: string;
  stashPath: string;
  /** Whether a connection test probes this mapping's paths. */
  probe: boolean;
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
    if (root || stashPath) {
      roots.push({ root, stashPath, probe: row.probe !== false });
    }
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

/** Whether Whisparr manages the download without importing into Stash. */
export function whisparrDownloadOnly(
  settings: Record<string, unknown> | null | undefined
): boolean {
  return settingFlag(settings?.whisparrDownloadOnly, false);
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
    (whisparrDownloadOnly(settings) || !!first.stashPath)
  );
}

/**
 * The status badge's tooltip: the last answer's content, or empty when there
 * is no answer. One line per label, so the Bootstrap tooltip needs
 * `white-space: pre-line`.
 */
export function whisparrCheckTip(check: WhisparrCheck | null): string {
  if (!check) return "";
  if (check.state === "ok") {
    return t("sdl.settings.providers.general.versionTip", {
      name: t("sdl.settings.providers.whisparr"),
      version: check.version ?? "",
    });
  }
  const reason = [serverText(check.detail), serverText(check.hint)]
    .filter(Boolean)
    .join(" · ");
  return reason
    ? t("sdl.settings.providers.whisparr.tipReason", { reason })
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

/** The service's root, for a link to a movie page. */
export function whisparrBaseUrl(
  settings: Record<string, unknown> | null | undefined
): string {
  return settingText(settings, "whisparrUrl")
    .replace(/\/+$/, "")
    .replace(/\/api\/v3$/i, "");
}
