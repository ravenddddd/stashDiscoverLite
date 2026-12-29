/**
 * One ledger row as a card.
 *
 * The whole card opens the scene (the dialog before the import, Stash's own
 * scene page after it), the cover and the title are the pointer target, and
 * the action group holds only what the current state can do. The provider chip
 * is the way into that service's own page.
 */
import {
  actOnDownload,
  listFiles,
  pickFile,
  startImport,
  type DownloadFile,
  type DownloadRow,
} from "@/api/downloads";
import { pluginErrorMessage } from "@/api/plugin-op";
import { whisparrAct } from "@/api/whisparr";
import { inLibrary, showsProgress } from "@/config/download-status";
import { whisparrBaseUrl } from "@/config/whisparr";
import { type DialogItem, openSceneDialog } from "@/features/dialog/controller";
import { ageText } from "@/lib/relative-time";
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import {
  Badge,
  Button,
  faArrowUpRightFromSquare,
  faWandMagicSparkles,
  faImage,
  faMagnifyingGlass,
  faPause,
  faPlay,
  faRotate,
  faTimes,
  faTrashCan,
  Icon,
  ProgressBar,
  Spinner,
} from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import { toast } from "@/ui/toast";
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";
import {
  badgeFor,
  canPickFile,
  coverUrl,
  errorText,
  etaText,
  fileErrorText,
  importWarnings,
  indexerLabel,
  isPaused,
  keyParts,
  providerHomeUrl,
  providerName,
  qualityText,
  rowTitle,
  speedText,
} from "./format";

/** Whisparr rows the service still owns; cancel stops them there. */
const CANCELLABLE = new Set([
  "waiting_release",
  "requested",
  "searching",
  "downloading",
  "import_pending",
  "blocked",
  "no_release",
  "upgrading",
]);
const RETRYABLE = new Set(["error", "cancelled"]);

const WHISPARR_TOASTS: Record<string, string> = {
  cancel: "sdl.downloads.action.cancel.done",
  retry: "sdl.downloads.action.retry.done",
};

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

export function Row(props: {
  row: DownloadRow;
  /** The dialog item this row opens; null when its key names no scene. */
  item: DialogItem | null;
  onChanged(): void;
  onDelete(row: DownloadRow): void;
  onSteps(row: DownloadRow): void;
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
  const warnings = inLibrary(row.status)
    ? importWarnings(row)
    : ([] as string[]);
  const badge = badgeFor(row);
  const indexer = indexerLabel(row);
  const home = providerHomeUrl(row, settings);

  const openScene = (): void => {
    // The page builds one item per row and registers the current page for
    // the dialog's walk; opening this exact object is what lets the arrows
    // step through the ledger.
    if (!props.item) return;
    openSceneDialog(props.item);
  };

  const act = (action: "pause" | "resume"): void => {
    setBusy(true);
    actOnDownload(row.scene_key, action)
      .then(() => {
        // The row itself shows the new state (the icon and the paused mark);
        // a toast would only repeat it.
        props.onChanged();
      })
      .catch((error: unknown) =>
        toast(
          t("sdl.general.failed", {
            subject: t(
              action === "pause"
                ? "sdl.downloads.action.pause"
                : "sdl.downloads.action.resume"
            ),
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
        toast(t(WHISPARR_TOASTS[action] ?? "sdl.downloads.action.retry.done"));
        props.onChanged();
      })
      .catch((error: unknown) =>
        toast(pluginErrorMessage(error), { variant: "danger" })
      )
      .finally(() => setBusy(false));
  };

  // The movie page's slug is the StashDB scene id (MovieResource's
  // TitleSlug = ForeignId), not the numeric internal id.
  const openWhisparr = (): void => {
    const base = whisparrBaseUrl(settings);
    if (!base || !parts.sceneId) return;
    window.open(
      `${base}/movie/${encodeURIComponent(parts.sceneId)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const queueImport = (): void => {
    setBusy(true);
    startImport(row.scene_key)
      .then(() => {
        props.onChanged();
      })
      .catch((error: unknown) =>
        toast(
          t("sdl.general.failed", {
            subject: t("sdl.downloads.action.import"),
            message: pluginErrorMessage(error),
          }),
          {
            variant: "danger",
          }
        )
      )
      .finally(() => setBusy(false));
  };

  const pickScan = (): void => {
    setBusy(true);
    listFiles(row.scene_key)
      .then((result) => {
        if (result.error) {
          toast(fileErrorText(result.error, providerName(row.provider)), {
            variant: "danger",
          });
          return;
        }
        if (result.files.length === 0) {
          toast(fileErrorText("no files", providerName(row.provider)), {
            variant: "danger",
          });
          return;
        }
        const only = result.files[0];
        if (result.files.length === 1 && only) {
          // One video is its own choice: queue it without a dialog.
          return pickFile(row.scene_key, only.path)
            .then(() => {
              props.onChanged();
            })
            .catch((error: unknown) =>
              toast(pluginErrorMessage(error), { variant: "danger" })
            );
        }
        props.onFiles(row, result.files);
      })
      .catch((error: unknown) =>
        toast(
          t("sdl.general.failed", {
            subject: t("sdl.downloads.action.import"),
            message: pluginErrorMessage(error),
          }),
          {
            variant: "danger",
          }
        )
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
    inLibrary(row.status) && String(row.local_id || "")
      ? appUrl(`/scenes/${encodeURIComponent(String(row.local_id))}`)
      : "";

  const stepsVisible =
    inLibrary(row.status) && (row.metadata_at === 0 || row.generate_at === 0);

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
          aria-label={titleContent}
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
                onClick={(event: { stopPropagation(): void }) =>
                  event.stopPropagation()
                }
              >
                {providerName(row.provider)}
              </a>
            ) : (
              <span className="sdl-dl-chip">{providerName(row.provider)}</span>
            )}
            {indexer ? <span className="sdl-dl-chip">{indexer}</span> : null}
          </div>
        </div>
        <div className="sdl-dl-line">
          <Badge variant={badge.variant}>{badge.text}</Badge>
          {showsProgress(row.status) ? (
            <>
              <ProgressBar
                className="sdl-dl-bar"
                variant={isPaused(row) ? "secondary" : undefined}
                now={percent}
                animated={!isPaused(row)}
                striped
              />
              <span className="sdl-dl-speed">
                {percent}%
                {isPaused(row)
                  ? ` · ${t("sdl.downloads.downloading.paused")}`
                  : ""}
                {!isPaused(row) && speed ? ` · ${speed}` : ""}
                {/* Whisparr's queue gives an ETA without a transfer rate;
                    the torrent clients report 0 speed when ETA is unknown. */}
                {!isPaused(row) && (whisparr || speed) && eta
                  ? ` · ${eta}`
                  : ""}
              </span>
            </>
          ) : null}
          {row.status === "done" ? (
            <span className="sdl-dl-note">
              {row.error
                ? errorText(row)
                : row.import_enabled
                  ? t("sdl.downloads.note.active.awaitingImport")
                  : t("sdl.downloads.note.completed.downloadOnly")}
            </span>
          ) : null}
          {row.status === "importing" ? (
            <span className="sdl-dl-note">
              {t("sdl.downloads.note.active.importing")}
            </span>
          ) : null}
          {row.status === "upgrading" ? (
            <span className="sdl-dl-note">
              {t("sdl.downloads.note.active.upgrading")}
            </span>
          ) : null}
          {row.status === "imported" ? (
            warnings.length === 0 ? (
              <span className="sdl-dl-note">
                {t("sdl.downloads.note.completed.scanned")}
              </span>
            ) : warnings.length === 1 ? (
              <span className="sdl-dl-note">
                {t("sdl.downloads.note.attention.scannedOne", {
                  detail: warnings[0] ?? "",
                })}
              </span>
            ) : (
              <Tip label={warnings.join("\n")}>
                <span className="sdl-dl-note sdl-dl-tip" tabIndex={0}>
                  {t("sdl.downloads.note.attention.scannedMany", {
                    n: warnings.length,
                  })}
                </span>
              </Tip>
            )
          ) : null}
          {row.status === "error" || row.status === "blocked" ? (
            <span className="sdl-dl-note">{errorText(row)}</span>
          ) : null}
          {row.status === "untracked" ? (
            <span className="sdl-dl-note">
              {t("sdl.downloads.note.active.untracked")}
            </span>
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
              title={
                isPaused(row)
                  ? t("sdl.downloads.action.resume")
                  : t("sdl.downloads.action.pause")
              }
              disabled={busy}
              onClick={() => act(isPaused(row) ? "resume" : "pause")}
            />
          ) : null}
          {row.status === "done" && row.import_enabled ? (
            <IconButton
              icon={faMagnifyingGlass}
              title={t("sdl.downloads.action.import")}
              busy={busy}
              onClick={canPickFile(row) ? pickScan : queueImport}
            />
          ) : null}
          {whisparr && CANCELLABLE.has(row.status) ? (
            <IconButton
              icon={faTimes}
              title={t("native.actions.cancel")}
              disabled={busy}
              onClick={() => whisparrDo("cancel")}
            />
          ) : null}
          {whisparr && (RETRYABLE.has(row.status) || movieGone) ? (
            <IconButton
              icon={faRotate}
              title={t("sdl.downloads.action.retry")}
              disabled={busy}
              onClick={() => whisparrDo("retry")}
            />
          ) : null}
          {whisparr &&
          parts.sceneId &&
          !movieGone &&
          row.status !== "error" &&
          whisparrBaseUrl(settings) ? (
            <IconButton
              icon={faArrowUpRightFromSquare}
              title={t("sdl.downloads.action.openProvider", {
                provider: providerName(row.provider),
              })}
              disabled={busy}
              onClick={openWhisparr}
            />
          ) : null}
          {row.status === "imported" && warnings.length > 0 ? (
            <IconButton
              icon={faRotate}
              title={t("sdl.downloads.action.reimport")}
              disabled={busy}
              onClick={queueImport}
            />
          ) : null}
          {stepsVisible ? (
            <IconButton
              icon={faWandMagicSparkles}
              title={t("sdl.downloads.action.steps")}
              disabled={busy}
              onClick={() => props.onSteps(row)}
            />
          ) : null}
          {row.status !== "importing" ? (
            <IconButton
              icon={faTrashCan}
              title={t("sdl.downloads.action.remove")}
              onClick={() => props.onDelete(row)}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
