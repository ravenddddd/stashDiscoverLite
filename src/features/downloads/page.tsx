// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The downloads view: every scene the reader pushed to a downloader.
 *
 * The rows are the plugin's own ledger (`api/downloads`); the resident
 * heartbeat is what asks the downloaders, so this page never does. It re-reads
 * the local rows every few seconds while it is on screen — a cheap read — and
 * a push, a completion or a failed torrent shows up on its own.
 *
 * A row is one card: the whole card opens the scene (the dialog before the
 * import, Stash's own scene page after it), the cover and the title are the
 * pointer target, and the action group holds only what the current state can
 * do. The provider chip is the way into that service's own page.
 */
import {
  clearDownload,
  downloadAction,
  type DownloadFile,
  type DownloadPage,
  type DownloadRow,
  downloadsPage,
  listFiles,
  pickFile,
  refreshRow,
  startImport,
} from "@/api/downloads";
import { pluginErrorMessage } from "@/api/plugin-op";
import { downloaderSpec } from "@/config/downloaders";
import { downloadStatusKey } from "@/config/download-status";
import { orderedSources, type SourceBox } from "@/config/source-order";
import { whisparrBaseUrl } from "@/config/whisparr";
import { whisparrAct } from "@/api/whisparr";
import { getStashBoxes } from "@/data/source-rows";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { openSceneDialog } from "@/features/dialog/controller";
import { ageText } from "@/lib/age";
import { boxNameForEndpoint } from "@/lib/box-name";
import { localImage, noteImage, prefetchImages } from "@/lib/image-cache";
import { t, tn } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import { LoadingIndicator } from "@/native/LoadingIndicator";
import { Pagination, PaginationIndex } from "@/native/Pagination";
import {
  Badge,
  Button,
  FormCheck,
  faArrowUpRightFromSquare,
  faCircleInfo,
  faEllipsis,
  faImage,
  faMagnifyingGlass,
  faPause,
  faPlay,
  faRotate,
  faTimes,
  faTrashCan,
  Icon,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ProgressBar,
  Spinner,
} from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import { toast } from "@/ui/toast";
import {
  readDownloadParams,
  writeDownloadParams,
  type DownloadParams,
} from "./address";
import { DownloadsToolbar, type DownloadSourceOption } from "./toolbar";

const POLL_MS = 2500;

/** Whisparr rows the service still owns; cancel stops them there. */
const CANCELLABLE = new Set([
  "waiting_release",
  "requested",
  "searching",
  "downloading",
  "import_pending",
  "blocked",
  "no_release",
]);
const RETRYABLE = new Set(["error", "cancelled"]);

/** Import failures only a manual pick can get past. */
const PICKABLE = new Set([
  "no duration",
  "no match",
  "durations unreadable",
  "scene not found",
]);

const WHISPARR_TOASTS: Record<string, string> = {
  cancel: "dp.whisparr.cancelledToast",
  retry: "dp.whisparr.retriedToast",
  track: "dp.whisparr.trackedToast",
  untrack: "dp.whisparr.untrackedToast",
};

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

function errorText(row: DownloadRow): string {
  const token = String(row.error || "");
  const counted = /^no match \((\d+) candidates\)$/.exec(token);
  if (counted)
    return t("dp.dl.errorNoMatchCandidates", { n: counted[1] ?? "" });
  return t(IMPORT_ERRORS[token] ?? "dp.dl.errorGeneric");
}

/** The reason a file-listing token gives, as a sentence. */
function fileErrorText(token: string): string {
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
function importWarnings(row: DownloadRow): string[] {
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
function providerName(provider: string): string {
  if (provider === "whisparr") return "Whisparr";
  return downloaderSpec(provider)?.name || t("dp.dl.unknownProvider");
}

/** The scene's cover: the cached file when there is one, else the source. */
function coverUrl(row: DownloadRow): string {
  noteImage(row.cover, row.cover_local);
  return localImage(row.cover) || row.cover || "";
}

/** The endpoint and scene id a ledger row's key carries. */
function keyParts(sceneKey: string): { endpoint: string; sceneId: string } {
  const at = String(sceneKey || "").lastIndexOf(":");
  if (at <= 0) return { endpoint: "", sceneId: "" };
  return { endpoint: sceneKey.slice(0, at), sceneId: sceneKey.slice(at + 1) };
}

/** Whether the client holds this torrent in a stopped state. */
function isPaused(row: DownloadRow): boolean {
  return (
    downloaderSpec(row.provider)?.stopped(String(row.state || "")) ?? false
  );
}

function speedText(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB/s`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB/s`;
  return `${Math.round(bytes)} B/s`;
}

function etaText(seconds: number): string {
  if (!seconds || seconds <= 0) return "";
  if (seconds >= 3600)
    return t("dp.dl.etaHours", { n: Math.round(seconds / 3600) });
  if (seconds >= 60)
    return t("dp.dl.etaMinutes", { n: Math.round(seconds / 60) });
  return t("dp.dl.etaSeconds", { n: Math.round(seconds) });
}

/** The service's own page: downloaders open their home, Whisparr its API root. */
function providerHomeUrl(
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
function qualityText(quality: string): string {
  const text = String(quality || "").trim();
  return text.toLowerCase() === "unknown" ? "" : text;
}

/** The title a row shows: release title, then the scene's own, then the key. */
function rowTitle(row: DownloadRow): string {
  if (row.title) return row.title;
  if (row.scene_title) return row.scene_title;
  const parts = keyParts(row.scene_key);
  return parts.sceneId || row.scene_key;
}

/** The variant and word a row's badge carries. */
function badgeFor(row: DownloadRow): { variant: string; text: string } {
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
function canPickFile(row: DownloadRow): boolean {
  if (row.status !== "done" || !row.import_enabled) return false;
  return (
    PICKABLE.has(row.error) || /^no match \(\d+ candidates\)$/.test(row.error)
  );
}

/** A short explanation kept behind a tooltip, not printed into the dialog. */
function HintIcon(props: { label: string }): unknown {
  return (
    <Tip label={props.label}>
      <span className="sdl-dl-info" tabIndex={0} aria-label={props.label}>
        <Icon icon={faCircleInfo} />
      </span>
    </Tip>
  );
}

function OptionLabel(props: { text: string; hint?: string }): unknown {
  if (!props.hint) return <>{props.text}</>;
  return (
    <span className="sdl-dl-option">
      {props.text}
      <HintIcon label={props.hint} />
    </span>
  );
}

/**
 * A word Stash's own catalog carries, or the English fallback when the host
 * does not expose react-intl (`tn` answers with the id in that case).
 */
function nativeWord(id: string, fallback: string): string {
  const text = tn(id);
  return text && text !== id ? text : fallback;
}

function IconButton(props: {
  icon?: unknown;
  title: string;
  disabled?: boolean;
  busy?: boolean;
  onClick(): void;
}): unknown {
  return (
    <Tip label={props.title}>
      <Button
        variant="secondary"
        aria-label={props.title}
        disabled={props.disabled || props.busy}
        onClick={props.onClick}
      >
        {props.busy ? (
          <Spinner animation="border" size="sm" role="status" />
        ) : (
          <Icon icon={props.icon} />
        )}
      </Button>
    </Tip>
  );
}

function Row(props: {
  row: DownloadRow;
  onChanged(): void;
  onDelete(row: DownloadRow): void;
  onMore(row: DownloadRow): void;
  onFiles(row: DownloadRow, files: DownloadFile[]): void;
}): unknown {
  const row = props.row;
  const settings = usePluginSettings();
  const [busy, setBusy] = React.useState(false);
  const parts = keyParts(row.scene_key);
  const cover = coverUrl(row);
  const percent = Math.round(Math.max(0, Math.min(1, row.progress)) * 100);
  const speed = speedText(row.dlspeed);
  const eta = etaText(row.eta);
  const tracked = !!(row.torrent_hash || row.torrent_id);
  const whisparr = row.provider === "whisparr";
  const movieGone = String(row.error || "") === "movie gone";
  const warnings =
    row.status === "imported" ? importWarnings(row) : ([] as string[]);
  const badge = badgeFor(row);
  const home = providerHomeUrl(row, settings);

  const openScene = (): void => {
    if (!parts.endpoint || !parts.sceneId) return;
    const localId = String(row.local_id || "");
    openSceneDialog({
      endpoint: parts.endpoint,
      boxName: boxNameForEndpoint(parts.endpoint),
      scene: { id: parts.sceneId, title: rowTitle(row) },
      images: cover ? [{ url: cover }] : [],
      ...(localId ? { state: "owned", localId } : {}),
    });
  };

  const act = (action: "pause" | "resume"): void => {
    setBusy(true);
    downloadAction(row.scene_key, action)
      .then(() => {
        toast(
          t(action === "pause" ? "dp.dl.pausedToast" : "dp.dl.resumedToast")
        );
        props.onChanged();
      })
      .catch((error: unknown) =>
        toast(
          t(action === "pause" ? "dp.dl.pauseFailed" : "dp.dl.resumeFailed", {
            message: pluginErrorMessage(error),
          }),
          { variant: "danger" }
        )
      )
      .finally(() => setBusy(false));
  };

  const whisparrDo = (action: "cancel" | "retry"): void => {
    setBusy(true);
    whisparrAct(row.scene_key, action)
      .then(() => {
        toast(t(WHISPARR_TOASTS[action] ?? "dp.whisparr.retriedToast"));
        props.onChanged();
      })
      .catch((error: unknown) =>
        toast(pluginErrorMessage(error), { variant: "danger" })
      )
      .finally(() => setBusy(false));
  };

  const openWhisparr = (): void => {
    const base = whisparrBaseUrl(settings);
    if (!base || !row.external_id) return;
    window.open(
      `${base}/movie/${encodeURIComponent(row.external_id)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const queueImport = (): void => {
    setBusy(true);
    startImport(row.scene_key)
      .then(() => {
        toast(t("dp.dl.importStarted"));
        props.onChanged();
      })
      .catch((error: unknown) =>
        toast(t("dp.dl.importFailed", { message: pluginErrorMessage(error) }), {
          variant: "danger",
        })
      )
      .finally(() => setBusy(false));
  };

  const pickScan = (): void => {
    setBusy(true);
    listFiles(row.scene_key)
      .then((result) => {
        if (result.error) {
          toast(fileErrorText(result.error), { variant: "danger" });
          return;
        }
        if (result.files.length <= 1) {
          toast(t("dp.dl.pickSingle"));
          return;
        }
        props.onFiles(row, result.files);
      })
      .catch((error: unknown) =>
        toast(t("dp.dl.pickFailed", { message: pluginErrorMessage(error) }), {
          variant: "danger",
        })
      )
      .finally(() => setBusy(false));
  };

  const onCardClick = (event: { target: unknown }): void => {
    if (window.getSelection?.()?.toString()) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("a,button,input,label")) return;
    openScene();
  };

  const titleContent = rowTitle(row);
  const importedLink =
    row.status === "imported" && !!String(row.local_id || "")
      ? appUrl(`/scenes/${encodeURIComponent(String(row.local_id))}`)
      : "";

  const moreVisible =
    row.status === "imported" &&
    (row.metadata_at === 0 || row.generate_at === 0);

  return (
    <div className="sdl-dl-row card" onClick={onCardClick}>
      {importedLink ? (
        <a
          className="sdl-dl-cover"
          href={importedLink}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("sdl.dialog.action.openInStash")}
          onClick={(event: { stopPropagation(): void }) =>
            event.stopPropagation()
          }
        >
          {cover ? (
            <img src={cover} alt="" loading="lazy" />
          ) : (
            <Icon icon={faImage} />
          )}
        </a>
      ) : (
        <button
          type="button"
          className="sdl-dl-cover"
          aria-label={t("dp.dl.openScene")}
          onClick={(event: { stopPropagation(): void }) => {
            event.stopPropagation();
            openScene();
          }}
        >
          {cover ? (
            <img src={cover} alt="" loading="lazy" />
          ) : (
            <Icon icon={faImage} />
          )}
        </button>
      )}
      <div className="sdl-dl-main">
        <div className="sdl-dl-text">
          <div className="sdl-dl-title-row">
            <div className="sdl-dl-title">{titleContent}</div>
            {qualityText(row.quality) ? (
              <span className="sdl-dl-chip">{qualityText(row.quality)}</span>
            ) : null}
          </div>
          <div className="sdl-dl-meta">
            {home ? (
              <a
                className="sdl-dl-chip sdl-dl-chip-link"
                href={home}
                target="_blank"
                rel="noopener noreferrer"
                title={t("dp.dl.openProvider", {
                  provider: providerName(row.provider),
                })}
                onClick={(event: { stopPropagation(): void }) =>
                  event.stopPropagation()
                }
              >
                {providerName(row.provider)}
              </a>
            ) : (
              <span className="sdl-dl-chip">{providerName(row.provider)}</span>
            )}
            {row.indexer ? (
              <span className="sdl-dl-chip">{row.indexer}</span>
            ) : null}
          </div>
        </div>
        <div className="sdl-dl-line">
          <Badge variant={badge.variant}>{badge.text}</Badge>
          {row.status === "downloading" ? (
            <>
              <ProgressBar
                className="sdl-dl-bar"
                variant={isPaused(row) ? "secondary" : undefined}
                now={percent}
                animated={!isPaused(row)}
                striped
              />
              <span className="sdl-dl-speed">
                {percent}%{isPaused(row) ? ` · ${t("dp.dl.paused")}` : ""}
                {!isPaused(row) && speed ? ` · ${speed}` : ""}
                {!isPaused(row) && eta ? ` · ${eta}` : ""}
              </span>
            </>
          ) : null}
          {row.status === "done" ? (
            <span className="sdl-dl-note">
              {row.error
                ? errorText(row)
                : row.import_enabled
                  ? t("dp.dl.awaitingImport")
                  : t("dp.dl.downloadOnly")}
            </span>
          ) : null}
          {row.status === "importing" ? (
            <span className="sdl-dl-note">{t("dp.dl.importingHint")}</span>
          ) : null}
          {row.status === "imported" ? (
            warnings.length === 0 ? (
              <span className="sdl-dl-note">{t("dp.dl.scanned")}</span>
            ) : warnings.length === 1 ? (
              <span className="sdl-dl-note">
                {t("dp.dl.scannedOne", { detail: warnings[0] ?? "" })}
              </span>
            ) : (
              <Tip label={warnings.join("\n")}>
                <span className="sdl-dl-note sdl-dl-tip" tabIndex={0}>
                  {t("dp.dl.scannedMany", { n: warnings.length })}
                </span>
              </Tip>
            )
          ) : null}
          {row.status === "error" || row.status === "blocked" ? (
            <span className="sdl-dl-note">{errorText(row)}</span>
          ) : null}
          {row.status === "untracked" ? (
            <span className="sdl-dl-note">{t("dp.dl.untrackedHint")}</span>
          ) : null}
        </div>
      </div>
      <div className="sdl-dl-aside">
        <span className="sdl-dl-time">
          {ageText(Date.now() - Number(row.added_at))}
        </span>
        <div className="sdl-dl-actions">
          {row.status === "downloading" && tracked && !whisparr ? (
            <IconButton
              icon={isPaused(row) ? faPlay : faPause}
              title={isPaused(row) ? t("dp.dl.resume") : t("dp.dl.pause")}
              disabled={busy}
              onClick={() => act(isPaused(row) ? "resume" : "pause")}
            />
          ) : null}
          {row.status === "done" && !!row.import_enabled ? (
            <IconButton
              icon={faMagnifyingGlass}
              title={t("dp.dl.importNow")}
              busy={busy}
              onClick={canPickFile(row) ? pickScan : queueImport}
            />
          ) : null}
          {whisparr && CANCELLABLE.has(row.status) ? (
            <IconButton
              icon={faTimes}
              title={t("dp.whisparr.cancel")}
              disabled={busy}
              onClick={() => whisparrDo("cancel")}
            />
          ) : null}
          {whisparr && (RETRYABLE.has(row.status) || movieGone) ? (
            <IconButton
              icon={faRotate}
              title={t("dp.whisparr.retry")}
              disabled={busy}
              onClick={() => whisparrDo("retry")}
            />
          ) : null}
          {whisparr &&
          row.external_id &&
          !movieGone &&
          row.status !== "error" &&
          whisparrBaseUrl(settings) ? (
            <IconButton
              icon={faArrowUpRightFromSquare}
              title={t("dp.whisparr.open")}
              disabled={busy}
              onClick={openWhisparr}
            />
          ) : null}
          {row.status === "imported" && warnings.length > 0 ? (
            <IconButton
              icon={faRotate}
              title={t("dp.dl.reimport")}
              disabled={busy}
              onClick={queueImport}
            />
          ) : null}
          {moreVisible ? (
            <IconButton
              icon={faEllipsis}
              title={t("dp.dl.more")}
              disabled={busy}
              onClick={() => props.onMore(row)}
            />
          ) : null}
          {row.status !== "importing" ? (
            <IconButton
              icon={faTrashCan}
              title={t("dp.dl.remove")}
              onClick={() => props.onDelete(row)}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function DeleteDialog(props: {
  row: DownloadRow;
  onClose(): void;
  onDone(): void;
}): unknown {
  const row = props.row;
  const settings = usePluginSettings();
  const [remove, setRemove] = React.useState(false);
  const [files, setFiles] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const id = React.useId();
  const spec = downloaderSpec(row.provider);
  const configured = Boolean(
    spec && String(settings?.[spec.urlKey] ?? "").trim()
  );
  const hasKey = !!(row.torrent_hash || row.torrent_id);
  const canRemove = hasKey && configured && spec !== undefined;
  const canFiles = canRemove && remove && row.status !== "imported";
  const reason = !configured
    ? t("dp.dl.removeUnconfigured")
    : !hasKey
      ? row.provider === "whisparr"
        ? t("dp.dl.removeNoKeyWhisparr")
        : t("dp.dl.removeNoKey")
      : "";

  const confirm = (): void => {
    setBusy(true);
    const action =
      canRemove && remove
        ? downloadAction(row.scene_key, "remove", files)
        : clearDownload(row.scene_key);
    action
      .then(() => {
        toast(
          t(canRemove && remove ? "dp.dl.removedToast" : "dp.dl.stoppedToast")
        );
        props.onDone();
      })
      .catch((error: unknown) =>
        toast(t("dp.dl.removeFailed", { message: pluginErrorMessage(error) }), {
          variant: "danger",
        })
      )
      .finally(() => setBusy(false));
  };

  return (
    <Modal show onHide={props.onClose} centered keyboard>
      <ModalHeader
        closeButton
        closeLabel={nativeWord("actions.close", "Close")}
      >
        <ModalTitle>{t("dp.dl.removeTitle")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>
          {t("dp.dl.removeBody", {
            provider: providerName(row.provider),
            title: rowTitle(row),
          })}{" "}
          <HintIcon label={t("dp.dl.removeLocalNote")} />
        </p>
        <FormCheck
          id={`${id}-remove`}
          type="checkbox"
          checked={remove}
          disabled={!canRemove}
          onChange={() => setRemove(!remove)}
          label={
            <OptionLabel
              text={t("dp.dl.removeFrom", {
                provider: providerName(row.provider),
              })}
              hint={canRemove ? undefined : reason}
            />
          }
        />
        <FormCheck
          id={`${id}-files`}
          type="checkbox"
          checked={files}
          disabled={!canFiles}
          onChange={() => setFiles(!files)}
          label={
            <OptionLabel
              text={t("dp.dl.removeFiles")}
              hint={
                canFiles
                  ? undefined
                  : canRemove && !remove
                    ? t("dp.dl.removeFileFirst")
                    : row.status === "imported"
                      ? t("dp.dl.removeImportedFiles")
                      : reason
              }
            />
          }
        />
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {nativeWord("actions.cancel", "Cancel")}
        </Button>
        <Button variant="danger" disabled={busy} onClick={confirm}>
          {busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            t("dp.dl.remove")
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function MoreDialog(props: {
  row: DownloadRow;
  onClose(): void;
  onDone(): void;
}): unknown {
  const row = props.row;
  const [metadata, setMetadata] = React.useState(row.metadata_at === 0);
  const [generate, setGenerate] = React.useState(row.generate_at === 0);
  const [busy, setBusy] = React.useState(false);
  const id = React.useId();
  const metadataDone = row.metadata_at !== 0;
  const generateDone = row.generate_at !== 0;
  const nothing = (!metadata || metadataDone) && (!generate || generateDone);

  const run = (): void => {
    setBusy(true);
    refreshRow(row.scene_key, { metadata, generate })
      .then(() => {
        toast(t("dp.dl.moreDone"));
        props.onDone();
      })
      .catch((error: unknown) =>
        toast(pluginErrorMessage(error), { variant: "danger" })
      )
      .finally(() => setBusy(false));
  };

  return (
    <Modal show onHide={props.onClose} centered keyboard>
      <ModalHeader
        closeButton
        closeLabel={nativeWord("actions.close", "Close")}
      >
        <ModalTitle>{t("dp.dl.moreTitle")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{rowTitle(row)}</p>
        <FormCheck
          id={`${id}-metadata`}
          type="checkbox"
          checked={metadataDone ? true : metadata}
          disabled={metadataDone}
          onChange={() => setMetadata(!metadata)}
          label={
            <OptionLabel
              text={t("dp.dl.moreMetadata")}
              hint={
                metadataDone
                  ? t("dp.dl.moreDoneMetadata")
                  : t("dp.dl.moreMetadataHint")
              }
            />
          }
        />
        <FormCheck
          id={`${id}-generate`}
          type="checkbox"
          checked={generateDone ? true : generate}
          disabled={generateDone}
          onChange={() => setGenerate(!generate)}
          label={
            <OptionLabel
              text={t("dp.dl.moreGenerate")}
              hint={
                generateDone
                  ? t("dp.dl.moreDoneGenerate")
                  : t("dp.dl.moreGenerateHint")
              }
            />
          }
        />
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {nativeWord("actions.cancel", "Cancel")}
        </Button>
        <Button variant="primary" disabled={busy || nothing} onClick={run}>
          {busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            t("dp.dl.moreRun")
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function FilesDialog(props: {
  row: DownloadRow;
  files: DownloadFile[];
  onClose(): void;
  onDone(): void;
}): unknown {
  const [chosen, setChosen] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const id = React.useId();

  const run = (): void => {
    const file = props.files[chosen];
    if (!file) return;
    setBusy(true);
    pickFile(props.row.scene_key, file.path)
      .then(() => {
        toast(t("dp.dl.pickStarted"));
        props.onDone();
      })
      .catch((error: unknown) =>
        toast(pluginErrorMessage(error), { variant: "danger" })
      )
      .finally(() => setBusy(false));
  };

  return (
    <Modal show onHide={props.onClose} centered size="lg" keyboard>
      <ModalHeader
        closeButton
        closeLabel={nativeWord("actions.close", "Close")}
      >
        <ModalTitle>{t("dp.dl.pickTitle")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>{t("dp.dl.pickHint")}</p>
        {props.files.map((file, index) => (
          <FormCheck
            key={file.path}
            id={`${id}-${index}`}
            type="radio"
            name={`${id}-file`}
            checked={chosen === index}
            onChange={() => setChosen(index)}
            label={
              file.duration
                ? `${file.path} · ${Math.round(file.size / (1024 * 1024))} MB · ${Math.floor(file.duration / 60)} min`
                : `${file.path} · ${Math.round(file.size / (1024 * 1024))} MB`
            }
          />
        ))}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {nativeWord("actions.cancel", "Cancel")}
        </Button>
        <Button variant="primary" disabled={busy} onClick={run}>
          {busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            t("dp.dl.pickConfirm")
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

export function DownloadsView(): unknown {
  const [data, setData] = React.useState<DownloadPage | null>(null);
  const [deleting, setDeleting] = React.useState<DownloadRow | null>(null);
  const [more, setMore] = React.useState<DownloadRow | null>(null);
  const [picking, setPicking] = React.useState<{
    row: DownloadRow;
    files: DownloadFile[];
  } | null>(null);
  const [params, setParams] = React.useState<DownloadParams>(() =>
    readDownloadParams(window.location.search)
  );
  const settings = usePluginSettings();
  const [boxes, setBoxes] = React.useState<SourceBox[]>([]);
  const request = React.useRef(0);

  const load = React.useCallback((): void => {
    const id = request.current + 1;
    request.current = id;
    downloadsPage({
      q: params.q,
      source: params.source,
      downloader: params.downloader,
      statuses: params.statuses,
      sort: params.sort,
      dir: params.dir,
      page: params.page,
      per: params.per,
    })
      .then((next) => {
        // A slow answer for an older query must not overwrite a newer one.
        if (id !== request.current) return;
        setData(next);
        for (const row of next.rows) noteImage(row.cover, row.cover_local);
        prefetchImages(next.rows.map((row) => row.cover));
      })
      .catch(() => {
        if (id === request.current) {
          setData({ rows: [], total: 0, downloaders: [] });
        }
      });
  }, [params]);

  React.useEffect(() => {
    load();
    // A hidden tab has no reader to show the ledger to; the browser would
    // throttle the beat anyway. Skipping it keeps the checks honest, and
    // coming back refreshes once immediately instead of waiting a tick.
    const timer = window.setInterval(() => {
      if (!document.hidden) load();
    }, POLL_MS);
    const onVisible = (): void => {
      if (!document.hidden) load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  React.useEffect(() => {
    let live = true;
    getStashBoxes()
      .then((next) => {
        if (live) setBoxes(next as SourceBox[]);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const update = React.useCallback(
    (patch: Partial<DownloadParams>, resetPage = false): void => {
      setParams((prev) => {
        const next: DownloadParams = {
          ...prev,
          ...patch,
          ...(resetPage ? { page: 1 } : {}),
        };
        writeDownloadParams(next);
        return next;
      });
    },
    []
  );

  const sources = React.useMemo<DownloadSourceOption[]>(
    () =>
      orderedSources(settings, boxes)
        .filter((entry) => entry.enabled)
        .map((entry) => ({
          endpoint: entry.endpoint,
          name: boxNameForEndpoint(entry.endpoint),
        })),
    [settings, boxes]
  );

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / params.per));
  const page = Math.min(params.page, totalPages);
  const filtered =
    Boolean(params.q) ||
    Boolean(params.source) ||
    Boolean(params.downloader) ||
    params.statuses.length > 0;

  // Clamp once the backend has answered; before that the page is unknown.
  React.useEffect(() => {
    if (data === null) return;
    if (params.page > totalPages) update({ page: totalPages });
  }, [data, params.page, totalPages, update]);

  return (
    <div>
      <DownloadsToolbar
        params={params}
        sources={sources}
        downloaders={data?.downloaders ?? []}
        onChange={update}
      />
      {data === null ? (
        <LoadingIndicator />
      ) : (
        <>
          <div className="sdl-dl-index">
            <PaginationIndex
              itemsPerPage={params.per}
              currentPage={page}
              totalItems={total}
              rowCount={rows.length}
            />
          </div>
          {total === 0 ? (
            filtered ? null : (
              <div className="sdl-dl-empty">{t("dp.dl.empty")}</div>
            )
          ) : (
            <div>
              {rows.map((row) => (
                <Row
                  key={row.scene_key}
                  row={row}
                  onChanged={load}
                  onDelete={setDeleting}
                  onMore={setMore}
                  onFiles={(next, files) => setPicking({ row: next, files })}
                />
              ))}
            </div>
          )}
          <div className="sdl-dl-pager">
            <Pagination
              itemsPerPage={params.per}
              currentPage={page}
              totalItems={total}
              onChangePage={(next) => update({ page: next })}
              pagePopupPlacement="top"
            />
          </div>
        </>
      )}
      {deleting ? (
        <DeleteDialog
          row={deleting}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            load();
          }}
        />
      ) : null}
      {more ? (
        <MoreDialog
          row={more}
          onClose={() => setMore(null)}
          onDone={() => {
            setMore(null);
            load();
          }}
        />
      ) : null}
      {picking ? (
        <FilesDialog
          row={picking.row}
          files={picking.files}
          onClose={() => setPicking(null)}
          onDone={() => {
            setPicking(null);
            load();
          }}
        />
      ) : null}
    </div>
  );
}
