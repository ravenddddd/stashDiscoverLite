/**
 * How a ledger row reads: its title, status word, error sentence and numbers.
 *
 * These are the downloads page's pure pieces. They take a row and return a
 * string, so the page, the card and the dialogs word a value the same way,
 * and a test can read one without mounting the card.
 */
import type { DownloadRow } from "@/api/downloads";
import { downloadStatusKey } from "@/config/download-status";
import { downloaderSpec } from "@/config/downloaders";
import { whisparrBaseUrl } from "@/config/whisparr";
import { localImage, noteImage } from "@/lib/image-cache";
import { t, tn } from "@/lib/i18n";

/**
 * The reasons the importer writes, and where they are worded.
 *
 * The ledger stores the backend's own tokens ("no files"), not sentences: they
 * are stable and the reader is not meant to see them. A token this build does
 * not know falls back to the generic sentence rather than leaking the English
 * token into a translated page.
 */
const IMPORT_ERRORS: Record<string, string> = {
  missing: "dp.dl.errorMissing",
  "import stopped": "dp.dl.errorImportStopped",
  "not in library": "dp.dl.errorNotInLibrary",
  "no duration": "dp.dl.errorNoDuration",
  "no match": "dp.dl.errorNoMatch",
  "no files": "dp.dl.errorNoFiles",
  "no folder": "dp.dl.errorNoFolder",
  "durations unreadable": "dp.dl.errorDurationsUnreadable",
  "scene not found": "dp.dl.errorSceneNotFound",
  "not configured": "dp.dl.errorNotConfigured",
  claim_timeout: "dp.dl.errorClaimTimeout",
  "movie gone": "dp.whisparr.movieGone",
};

/** Import failures only a manual pick can get past. */
const PICKABLE = new Set([
  "no duration",
  "no match",
  "durations unreadable",
  "scene not found",
]);

export function errorText(row: DownloadRow): string {
  const token = String(row.error || "");
  const counted = /^no match \((\d+) candidates\)$/.exec(token);
  if (counted)
    return t("dp.dl.errorNoMatchCandidates", { n: counted[1] ?? "" });
  return t(IMPORT_ERRORS[token] ?? "dp.dl.errorGeneric");
}

/** The reason a file-listing token gives, as a sentence. */
export function fileErrorText(token: string): string {
  return t(IMPORT_ERRORS[token] ?? "dp.dl.errorGeneric");
}

/** An entity the importer left out, as the backend recorded it. */
interface ImportWarning {
  kind?: string;
  name?: string;
  reason?: string;
  other?: string;
}

const WARNING_REASONS: Record<string, string> = {
  ambiguous_name: "dp.dl.warning.ambiguousName",
  ambiguous_alias: "dp.dl.warning.ambiguousAlias",
  alias_collision: "dp.dl.warning.aliasCollision",
  name_exists: "dp.dl.warning.nameExists",
  duplicate_alias: "dp.dl.warning.duplicateAlias",
};

/** Stash's own names for the three kinds the importer can skip. */
const KIND_FALLBACKS: Record<string, string> = {
  performer: "Performer",
  studio: "Studio",
  tag: "Tag",
};

function kindWord(kind: string): string {
  const fallback = KIND_FALLBACKS[kind];
  if (!fallback) return t("dp.dl.kind.unknown");
  const text = tn(kind);
  return text && text !== kind ? text : fallback;
}

/**
 * The skipped entities as sentences.
 *
 * The ledger stores a JSON array rather than a sentence: the reason is ours
 * and translated, while the entity names are the source's own words and must
 * not be. A value this build cannot parse reads as no warnings rather than
 * breaking the row.
 */
export function importWarnings(row: DownloadRow): string[] {
  if (!row.warnings) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.warnings);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.map((entry) => {
    const warning = (entry ?? {}) as ImportWarning;
    const reason =
      WARNING_REASONS[String(warning.reason ?? "")] ?? "dp.dl.warning.generic";
    return t(reason, {
      kind: kindWord(String(warning.kind ?? "")),
      name: String(warning.name ?? ""),
      other: String(warning.other ?? ""),
    });
  });
}

/** The provider's name as a reader knows it, not the settings slug. */
export function providerName(provider: string): string {
  if (provider === "whisparr") return "Whisparr";
  return downloaderSpec(provider)?.name || t("dp.dl.unknownProvider");
}

/** The scene's cover: the cached file when there is one, else the source. */
export function coverUrl(row: DownloadRow): string {
  noteImage(row.cover, row.cover_local);
  return localImage(row.cover) || row.cover || "";
}

/** The endpoint and scene id a ledger row's key carries. */
export function keyParts(sceneKey: string): {
  endpoint: string;
  sceneId: string;
} {
  const at = String(sceneKey || "").lastIndexOf(":");
  if (at <= 0) return { endpoint: "", sceneId: "" };
  return { endpoint: sceneKey.slice(0, at), sceneId: sceneKey.slice(at + 1) };
}

/** Whether the client holds this torrent in a stopped state. */
export function isPaused(row: DownloadRow): boolean {
  return (
    downloaderSpec(row.provider)?.stopped(String(row.state || "")) ?? false
  );
}

export function speedText(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB/s`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB/s`;
  return `${Math.round(bytes)} B/s`;
}

export function etaText(seconds: number): string {
  if (!seconds || seconds <= 0) return "";
  if (seconds >= 3600)
    return t("dp.dl.etaHours", { n: Math.round(seconds / 3600) });
  if (seconds >= 60)
    return t("dp.dl.etaMinutes", { n: Math.round(seconds / 60) });
  return t("dp.dl.etaSeconds", { n: Math.round(seconds) });
}

/** The service's own page: downloaders open their home, Whisparr its API root. */
export function providerHomeUrl(
  row: DownloadRow,
  settings: Record<string, unknown>
): string {
  if (row.provider === "whisparr") return whisparrBaseUrl(settings);
  const spec = downloaderSpec(row.provider);
  if (!spec) return "";
  const configured = String(settings?.[spec.urlKey] ?? "")
    .trim()
    .replace(/\/+$/, "");
  if (!configured) return "";
  if (spec.id === "transmission") {
    const base = configured
      .replace(/\/transmission\/rpc$/i, "")
      .replace(/\/rpc$/i, "")
      .replace(/\/+$/, "");
    return `${base}/transmission/web/`;
  }
  return configured;
}

/** A quality Whisparr could not name is no quality at all. */
export function qualityText(quality: string): string {
  const text = String(quality || "").trim();
  return text.toLowerCase() === "unknown" ? "" : text;
}

/** The title a row shows: release title, then the scene's own, then the key. */
export function rowTitle(row: DownloadRow): string {
  if (row.title) return row.title;
  if (row.scene_title) return row.scene_title;
  const parts = keyParts(row.scene_key);
  return parts.sceneId || row.scene_key;
}

/** The variant and word a row's badge carries. */
export function badgeFor(row: DownloadRow): { variant: string; text: string } {
  if (row.status === "done") {
    if (row.error)
      return { variant: "warning", text: t("dp.dl.status.attention") };
    if (row.import_enabled)
      return { variant: "info", text: t("dp.dl.status.awaiting") };
    return { variant: "success", text: t("dp.dl.status.imported") };
  }
  if (row.status === "imported") {
    const conflicts = importWarnings(row).length > 0;
    return conflicts
      ? { variant: "warning", text: t("dp.dl.status.conflict") }
      : { variant: "success", text: t("dp.dl.status.imported") };
  }
  if (row.status === "importing")
    return { variant: "info", text: t("dp.dl.status.importing") };
  if (row.status === "untracked")
    return { variant: "info", text: t("dp.dl.status.untracked") };
  if (row.status === "error" || row.status === "unknown")
    return { variant: "danger", text: t("dp.dl.status.error") };
  if (row.status === "blocked")
    return { variant: "danger", text: t("dp.whisparr.blocked") };
  if (row.status === "no_release")
    return { variant: "warning", text: t("dp.whisparr.noRelease") };
  if (row.status === "cancelled")
    return { variant: "warning", text: t("dp.whisparr.cancelled") };
  return { variant: "info", text: t(downloadStatusKey(row.status)) };
}

/** Whether the row's scan button opens the file picker instead. */
export function canPickFile(row: DownloadRow): boolean {
  if (row.status !== "done" || !row.import_enabled) return false;
  return (
    PICKABLE.has(row.error) || /^no match \(\d+ candidates\)$/.test(row.error)
  );
}
