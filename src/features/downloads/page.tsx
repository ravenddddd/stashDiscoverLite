// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The downloads view: every scene the reader pushed to a downloader.
 *
 * The rows are the plugin's own ledger (`api/downloads`); the resident
 * heartbeat is what asks the downloaders, so this page never does. It re-reads
 * the local rows every few seconds while it is on screen — a cheap read — and
 * a push, a completion or a failed torrent shows up on its own.
 *
 * A row carries its scene's cover (the server joins the catalog), opens the
 * scene dialog, and offers the client's own controls: pause/resume, remove.
 * The lock that keeps a scene to one download lives in the search panel; here
 * a row can be forgotten ("stop tracking"), which is also what unlocks it.
 */
import {
  clearDownload,
  downloadAction,
  type DownloadRow,
  listDownloads,
  resetImport,
  startImport,
} from "@/api/downloads";
import { pluginErrorMessage } from "@/api/plugin-op";
import { downloaderName, downloaderSpec } from "@/config/downloaders";
import { whisparrBaseUrl } from "@/config/whisparr";
import { whisparrAct } from "@/api/whisparr";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { openSceneDialog } from "@/features/dialog/controller";
import { ageText } from "@/lib/age";
import { boxNameForEndpoint } from "@/lib/box-name";
import { localImage, noteImage, prefetchImages } from "@/lib/image-cache";
import { t, tn } from "@/lib/i18n";
import { LoadingIndicator } from "@/native/LoadingIndicator";
import {
  Badge,
  Button,
  FormCheck,
  faArrowUpRightFromSquare,
  faBan,
  faBell,
  faBellSlash,
  faDownload,
  faEye,
  faImage,
  faLinkSlash,
  faPause,
  faPlay,
  faRotate,
  faTrashCan,
  Icon,
  ProgressBar,
} from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import { toast } from "@/ui/toast";

const POLL_MS = 2500;

type Filter = "all" | "downloading" | "done" | "imported" | "attention";

/** Whisparr rows still owned by the service; cancel stops them there. */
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
const WHISPARR_TOASTS: Record<string, string> = {
  cancel: "dp.whisparr.cancelledToast",
  retry: "dp.whisparr.retriedToast",
  track: "dp.whisparr.trackedToast",
  untrack: "dp.whisparr.untrackedToast",
};

/** Which filter a row belongs to; `untracked` is something to look at. */
function bucket(row: DownloadRow): Exclude<Filter, "all"> {
  if (row.status === "downloading") return "downloading";
  if (row.status === "done" || row.status === "importing") return "done";
  if (row.status === "imported") return "imported";
  return "attention";
}

const STATUS_KEYS: Record<string, string> = {
  downloading: "dp.dl.status.downloading",
  done: "dp.dl.status.done",
  importing: "dp.dl.status.importing",
  imported: "dp.dl.status.imported",
  untracked: "dp.dl.status.untracked",
  unknown: "dp.dl.status.unknown",
  error: "dp.dl.status.error",
  // Whisparr's own states read the same where they overlap; the rest are the
  // *arr service's half of the wait.
  waiting_release: "dp.whisparr.waitingRelease",
  requested: "dp.whisparr.requested",
  searching: "dp.whisparr.searching",
  import_pending: "dp.whisparr.importPending",
  blocked: "dp.whisparr.blocked",
  no_release: "dp.whisparr.noRelease",
  cancelled: "dp.whisparr.cancelled",
};

function statusVariant(row: DownloadRow): string {
  if (row.status === "downloading" || row.status === "importing") return "info";
  if (row.status === "done" || row.status === "imported") return "success";
  if (row.status === "error") return "danger";
  return "secondary";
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

/** The endpoint and scene id a ledger row's key carries. */
function keyParts(sceneKey: string): { endpoint: string; sceneId: string } {
  const at = String(sceneKey || "").lastIndexOf(":");
  if (at <= 0) return { endpoint: "", sceneId: "" };
  return { endpoint: sceneKey.slice(0, at), sceneId: sceneKey.slice(at + 1) };
}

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
  "no files": "dp.dl.errorNoFiles",
  "no folder": "dp.dl.errorNoFolder",
  "durations unreadable": "dp.dl.errorDurationsUnreadable",
  "scene not found": "dp.dl.errorSceneNotFound",
};

function errorText(row: DownloadRow): string {
  return t(IMPORT_ERRORS[row.error] ?? "dp.dl.errorGeneric");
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
  return downloaderName(provider) || t("dp.dl.unknownProvider");
}

/** The scene's cover: the cached file when there is one, else the source. */
function coverUrl(row: DownloadRow): string {
  noteImage(row.cover, row.cover_local);
  return localImage(row.cover) || row.cover || "";
}

function IconButton(props: {
  icon: unknown;
  title: string;
  disabled?: boolean;
  onClick(): void;
}): unknown {
  return (
    <Tip label={props.title}>
      <Button
        size="sm"
        variant="secondary"
        className="sdl-dl-button"
        aria-label={props.title}
        disabled={props.disabled}
        onClick={props.onClick}
      >
        <Icon icon={props.icon} />
      </Button>
    </Tip>
  );
}

function Row(props: {
  row: DownloadRow;
  /** The row changed (a removal or a queued import): re-read the ledger. */
  onChanged(): void;
  /** Ask the page for the removal confirmation. */
  onRemove(row: DownloadRow): void;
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
  const warnings =
    row.status === "imported" ? importWarnings(row) : ([] as string[]);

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

  const openScene = (): void => {
    if (!parts.endpoint || !parts.sceneId) return;
    // An imported row knows the local scene; the dialog then shows the
    // in-library branch and opens that record directly, without relying on
    // the source link the import may not have written.
    const localId = String(row.local_id || "");
    openSceneDialog({
      endpoint: parts.endpoint,
      // The details block draws its source row only when the item names
      // the box; the ledger's `source` is the torrent's, not the box name.
      boxName: boxNameForEndpoint(parts.endpoint),
      scene: { id: parts.sceneId, title: row.title },
      images: cover ? [{ url: cover }] : [],
      ...(localId ? { state: "owned", localId } : {}),
    });
  };

  const whisparr = row.provider === "whisparr";
  const whisparrDo = (
    action: "cancel" | "retry" | "track" | "untrack"
  ): void => {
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

  const removeTracking = (): void => {
    clearDownload(row.scene_key)
      .then(() => {
        toast(t("dp.dl.stoppedToast"));
        props.onChanged();
      })
      .catch(() => toast(t("dp.dl.stopFailed"), { variant: "danger" }));
  };

  // A task canceled in Stash's queue never writes its row back; this is the
  // immediate way out, and the manual import is offered again afterwards.
  const stopImport = (): void => {
    resetImport(row.scene_key)
      .then(() => {
        toast(t("dp.dl.resetImportDone"));
        props.onChanged();
      })
      .catch((error: unknown) =>
        toast(
          t("dp.dl.resetImportFailed", { message: pluginErrorMessage(error) }),
          {
            variant: "danger",
          }
        )
      );
  };

  const queueImport = (): void => {
    startImport(row.scene_key)
      .then(() => {
        toast(t("dp.dl.importStarted"));
        props.onChanged();
      })
      .catch((error: unknown) =>
        toast(t("dp.dl.importFailed", { message: pluginErrorMessage(error) }), {
          variant: "danger",
        })
      );
  };

  return (
    <div className="sdl-dl-row">
      <div className="sdl-dl-cover" aria-hidden={!cover}>
        {cover ? (
          <img src={cover} alt="" loading="lazy" />
        ) : (
          <Icon icon={faImage} />
        )}
      </div>
      <div className="sdl-dl-main">
        <div className="sdl-dl-title" title={row.title || row.scene_key}>
          {row.title || parts.sceneId || row.scene_key}
        </div>
        <div className="sdl-dl-meta">
          {providerName(row.provider)}
          {row.quality ? <> · {row.quality}</> : null}
          {row.indexer ? <> · {row.indexer}</> : null}
          {" · "}
          {t("dp.dl.addedAgo", {
            age: ageText(Date.now() - Number(row.added_at)),
          })}
        </div>
        <div className="sdl-dl-line">
          <Badge variant={statusVariant(row)}>
            {t(STATUS_KEYS[row.status] ?? "dp.dl.status.unknown")}
          </Badge>
          {row.status === "downloading" ? (
            <>
              <ProgressBar
                className="sdl-dl-bar"
                now={percent}
                animated
                striped
              />
              <span className="sdl-dl-speed">
                {percent}%{speed ? ` · ${speed}` : ""}
                {eta ? ` · ${eta}` : ""}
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
          {row.status === "error" || row.status === "blocked" ? (
            <span className="sdl-dl-note">{errorText(row)}</span>
          ) : null}
          {row.status === "untracked" ? (
            <span className="sdl-dl-note">{t("dp.dl.untrackedHint")}</span>
          ) : null}
        </div>
        {warnings.length ? (
          <div className="sdl-dl-warnings">
            {warnings.map((text, index) => (
              <span className="sdl-dl-warning text-warning" key={index}>
                {text}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <div className="sdl-dl-actions">
        {row.status === "downloading" &&
        tracked &&
        row.provider !== "whisparr" ? (
          <IconButton
            icon={isPaused(row) ? faPlay : faPause}
            title={isPaused(row) ? t("dp.dl.resume") : t("dp.dl.pause")}
            disabled={busy}
            onClick={() => act(isPaused(row) ? "resume" : "pause")}
          />
        ) : null}
        {row.status === "done" && row.import_enabled ? (
          <IconButton
            icon={faDownload}
            title={t("dp.dl.importNow")}
            onClick={queueImport}
          />
        ) : null}
        {row.status === "importing" ? (
          <IconButton
            icon={faRotate}
            title={t("dp.dl.resetImport")}
            onClick={stopImport}
          />
        ) : null}
        {whisparr && CANCELLABLE.has(row.status) ? (
          <IconButton
            icon={faBan}
            title={t("dp.whisparr.cancel")}
            disabled={busy}
            onClick={() => whisparrDo("cancel")}
          />
        ) : null}
        {whisparr && RETRYABLE.has(row.status) ? (
          <IconButton
            icon={faRotate}
            title={t("dp.whisparr.retry")}
            disabled={busy}
            onClick={() => whisparrDo("retry")}
          />
        ) : null}
        {whisparr && row.status === "imported" ? (
          <IconButton
            icon={row.track_upgrades ? faBellSlash : faBell}
            title={
              row.track_upgrades
                ? t("dp.whisparr.untrack")
                : t("dp.whisparr.track")
            }
            disabled={busy}
            onClick={() => whisparrDo(row.track_upgrades ? "untrack" : "track")}
          />
        ) : null}
        {whisparr && row.external_id && whisparrBaseUrl(settings) ? (
          <IconButton
            icon={faArrowUpRightFromSquare}
            title={t("dp.whisparr.open")}
            onClick={openWhisparr}
          />
        ) : null}
        {parts.endpoint && parts.sceneId ? (
          <IconButton
            icon={faEye}
            title={t("dp.dl.openScene")}
            onClick={openScene}
          />
        ) : null}
        <IconButton
          icon={faLinkSlash}
          title={t("dp.dl.stopTracking")}
          onClick={removeTracking}
        />
        {row.provider !== "whisparr" ? (
          <IconButton
            icon={faTrashCan}
            title={t("dp.dl.remove")}
            onClick={() => props.onRemove(row)}
          />
        ) : null}
      </div>
    </div>
  );
}

export function DownloadsView(): unknown {
  const [rows, setRows] = React.useState<DownloadRow[] | null>(null);
  const [filter, setFilter] = React.useState<Filter>("all");
  const [removing, setRemoving] = React.useState<DownloadRow | null>(null);
  const [deleteFiles, setDeleteFiles] = React.useState(false);
  const [removingBusy, setRemovingBusy] = React.useState(false);

  const load = React.useCallback((): void => {
    listDownloads()
      .then((next) => {
        setRows(next);
        // The ledger rows carry the catalog's covers; queueing them here fills
        // the image pool the same way the lists do. Seed the local paths
        // first, or covers already on disk would be queued for an op that
        // only confirms them; the queue also skips what it tried this
        // session, so the 2.5s poll does not ask twice.
        for (const row of next) noteImage(row.cover, row.cover_local);
        prefetchImages(next.map((row) => row.cover));
      })
      .catch(() => setRows([]));
  }, []);

  React.useEffect(() => {
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const all = rows ?? [];
  const counts: Record<Filter, number> = {
    all: all.length,
    downloading: 0,
    done: 0,
    imported: 0,
    attention: 0,
  };
  for (const row of all) counts[bucket(row)] += 1;
  const shown =
    filter === "all" ? all : all.filter((row) => bucket(row) === filter);

  const filters: Array<{ id: Filter; label: string }> = [
    { id: "all", label: t("dp.dl.filter.all") },
    { id: "downloading", label: t("dp.dl.filter.downloading") },
    { id: "done", label: t("dp.dl.filter.done") },
    { id: "imported", label: t("dp.dl.filter.imported") },
    { id: "attention", label: t("dp.dl.filter.attention") },
  ];

  const askRemove = (row: DownloadRow): void => {
    setDeleteFiles(false);
    setRemoving(row);
  };

  const confirmRemove = (): void => {
    if (!removing) return;
    setRemovingBusy(true);
    downloadAction(removing.scene_key, "remove", deleteFiles)
      .then(() => {
        toast(t("dp.dl.removedToast"));
        setRemoving(null);
        load();
      })
      .catch((error: unknown) =>
        toast(t("dp.dl.removeFailed", { message: pluginErrorMessage(error) }), {
          variant: "danger",
        })
      )
      .finally(() => setRemovingBusy(false));
  };

  return (
    <div className="sdl-dl">
      {/* Native nav pills: the active pill is the one thing a theme repaints,
          so the row follows the palette instead of naming its own accent. */}
      <ul className="nav nav-pills sdl-dl-filters">
        {filters.map((entry) => (
          <li className="nav-item" key={entry.id}>
            <button
              type="button"
              className={
                "nav-link sdl-dl-filter" +
                (entry.id === filter ? " active" : "")
              }
              aria-pressed={entry.id === filter}
              onClick={() => setFilter(entry.id)}
            >
              {entry.label}
              <span className="sdl-dl-count">{counts[entry.id]}</span>
            </button>
          </li>
        ))}
      </ul>
      {rows === null ? (
        <LoadingIndicator />
      ) : shown.length === 0 ? (
        <div className="sdl-dl-empty">
          {all.length === 0 ? t("dp.dl.empty") : t("dp.dl.emptyFilter")}
        </div>
      ) : (
        <div className="sdl-dl-card">
          {shown.map((row) => (
            <Row
              key={row.scene_key}
              row={row}
              onChanged={load}
              onRemove={askRemove}
            />
          ))}
        </div>
      )}
      {removing ? (
        <ConfirmDialog
          title={t("dp.dl.removeTitle")}
          busy={removingBusy}
          onClose={() => setRemoving(null)}
          onConfirm={confirmRemove}
        >
          <p>
            {t("dp.dl.removeBody", {
              provider: providerName(removing.provider),
              title: removing.title || removing.scene_key,
            })}
          </p>
          <FormCheck
            id="sdl-dl-remove-files"
            type="checkbox"
            checked={deleteFiles}
            onChange={() => setDeleteFiles(!deleteFiles)}
            label={t("dp.dl.removeFiles")}
          />
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
