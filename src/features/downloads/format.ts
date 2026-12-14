/**
 * How a ledger row reads: its title, status word, error sentence and numbers.
 *
 * These are the downloads page's pure pieces. They take a row and return a
 * string, so the page, the card and the dialogs word a value the same way,
 * and a test can read one without mounting the card.
 */
import type { DownloadRow } from "@/api/downloads";
import { ENTITY_KIND_KEYS } from "@/data/entity-kind";
import { downloadStatusKey, inLibrary } from "@/config/download-status";
import { downloaderSpec } from "@/config/downloaders";
import { indexerSpec } from "@/config/indexers";
import { whisparrBaseUrl } from "@/config/whisparr";
import { localImage, noteImage } from "@/lib/image-cache";
import { formatNumber, t } from "@/lib/i18n";

/**
 * The reasons the importer writes, and where they are worded.
 *
 * The ledger stores the backend's own tokens ("no files"), not sentences: they
 * are stable and the reader is not meant to see them. A token this build does
 * not know falls back to the generic sentence rather than leaking the English
 * token into a translated page.
 */
const IMPORT_ERRORS: Record<string, string> = {
  missing: "sdl.downloads.note.error.missing",
  "import stopped": "sdl.downloads.note.error.importStopped",
  "not in library": "sdl.downloads.note.error.notInLibrary",
  "no duration": "sdl.downloads.note.error.noDuration",
  "no match": "sdl.downloads.note.error.noMatch",
  "no files": "sdl.downloads.note.error.noFiles",
  "no folder": "sdl.downloads.note.error.noFolder",
  "durations unreadable": "sdl.downloads.note.error.durationsUnreadable",
  "scene not found": "sdl.downloads.note.error.sceneNotFound",
  "not configured": "sdl.downloads.note.error.notConfigured",
  claim_timeout: "sdl.downloads.note.error.claimTimeout",
  "movie gone": "sdl.downloads.note.error.notInWhisparr",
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
    return t("sdl.downloads.note.error.noMatchCandidates", {
      n: counted[1] ?? "",
    });
  return t(IMPORT_ERRORS[token] ?? "sdl.downloads.note.error.generic", {
    provider: providerName(row.provider),
  });
}

/** The reason a file-listing token gives, as a sentence. */
export function fileErrorText(token: string, provider: string): string {
  return t(IMPORT_ERRORS[token] ?? "sdl.downloads.note.error.generic", {
    provider,
  });
}

/** An entity the importer left out, as the backend recorded it. */
interface ImportWarning {
  kind?: string;
  name?: string;
  reason?: string;
  other?: string;
}

const WARNING_REASONS: Record<string, string> = {
  alias_collision: "sdl.downloads.conflict.warning.aliasCollision",
  ambiguous_alias: "sdl.downloads.conflict.warning.ambiguousAlias",
  ambiguous_name: "sdl.downloads.conflict.warning.ambiguousName",
  duplicate_alias: "sdl.downloads.conflict.warning.duplicateAlias",
  name_exists: "sdl.downloads.conflict.warning.nameExists",
};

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
      WARNING_REASONS[String(warning.reason ?? "")] ??
      "sdl.downloads.conflict.warning.generic";
    return t(reason, {
      kind: warning.kind
        ? t(ENTITY_KIND_KEYS[warning.kind as keyof typeof ENTITY_KIND_KEYS].one)
        : "",
      name: String(warning.name ?? ""),
      other: String(warning.other ?? ""),
    });
  });
}

/** The provider's name as a reader knows it, not the settings slug. */
export function providerName(provider: string): string {
  if (provider === "whisparr") return "Whisparr";
  return (
    downloaderSpec(provider)?.name || t("sdl.downloads.general.unknownProvider")
  );
}

/**
 * The indexer chip's text.
 *
 * A direct push records the manager that answered the search, so the chip
 * reads like the Whisparr queue's own name ("The Pirate Bay (Prowlarr)"); a
 * row without one — every Whisparr row, and pushes from older builds — keeps
 * the name as stored.
 */
export function indexerLabel(row: {
  indexer?: string;
  indexer_type?: string;
}): string {
  const name = String(row.indexer ?? "").trim();
  if (!name) return "";
  const manager = indexerSpec(row.indexer_type)?.name ?? "";
  return manager ? `${name} (${manager})` : name;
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

/** The time part of an ETA, in the locale's own unit spelling ("5 hrs"). */
function etaTime(seconds: number): string {
  if (seconds >= 3600)
    return formatNumber(Math.round(seconds / 3600), {
      style: "unit",
      unit: "hour",
      unitDisplay: "short",
    });
  if (seconds >= 60)
    return formatNumber(Math.round(seconds / 60), {
      style: "unit",
      unit: "minute",
      unitDisplay: "short",
    });
  return formatNumber(Math.round(seconds), {
    style: "unit",
    unit: "second",
    unitDisplay: "short",
  });
}

export function etaText(seconds: number): string {
  if (!seconds || seconds <= 0) return "";
  return t("sdl.downloads.downloading.eta", { time: etaTime(seconds) });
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
      return { variant: "warning", text: t("sdl.downloads.status.attention") };
    if (row.import_enabled)
      return { variant: "info", text: t("sdl.downloads.status.awaiting") };
    return { variant: "success", text: t("sdl.downloads.status.imported") };
  }
  if (inLibrary(row.status)) {
    const conflicts = importWarnings(row).length > 0;
    if (conflicts)
      return { variant: "warning", text: t("sdl.downloads.status.conflict") };
    return row.status === "imported"
      ? { variant: "success", text: t("sdl.downloads.status.imported") }
      : { variant: "info", text: t("sdl.downloads.status.upgrading") };
  }
  if (row.status === "importing")
    return { variant: "info", text: t("sdl.downloads.status.importing") };
  if (row.status === "untracked")
    return { variant: "info", text: t("sdl.downloads.status.untracked") };
  if (row.status === "error" || row.status === "unknown")
    return { variant: "danger", text: t("sdl.downloads.status.error") };
  if (row.status === "blocked")
    return {
      variant: "danger",
      text: t("sdl.provider.whisparr.status.blocked"),
    };
  if (row.status === "no_release")
    return {
      variant: "warning",
      text: t("sdl.provider.whisparr.status.noRelease"),
    };
  if (row.status === "cancelled")
    return {
      variant: "warning",
      text: t("sdl.provider.whisparr.status.cancelled"),
    };
  return { variant: "info", text: t(downloadStatusKey(row.status)) };
}

/** Whether the row's scan button opens the file picker instead. */
export function canPickFile(row: DownloadRow): boolean {
  if (row.status !== "done" || !row.import_enabled) return false;
  return (
    PICKABLE.has(row.error) || /^no match \(\d+ candidates\)$/.test(row.error)
  );
}
