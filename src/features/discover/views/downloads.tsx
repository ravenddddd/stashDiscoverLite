// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The downloads view: every scene the reader pushed to a downloader.
 *
 * The rows are the plugin's own ledger (`api/downloads`); the resident
 * heartbeat is what asks the downloaders, so this page never does. It re-reads
 * the local rows every few seconds while it is on screen — a cheap read — and
 * a push, a completion or a failed torrent shows up on its own.
 *
 * The lock that keeps a scene to one download lives in the search panel; here
 * a row can be forgotten ("stop tracking"), which is also what unlocks it.
 */
import { runPluginTask } from "@/api/catalog";
import {
  clearDownload,
  type DownloadRow,
  listDownloads,
} from "@/api/downloads";
import { pluginErrorMessage } from "@/api/plugin-op";
import { ageText } from "@/lib/age";
import { boxWebBase } from "@/lib/box-url";
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import { LoadingIndicator } from "@/native/LoadingIndicator";
import { Badge, Button, ProgressBar } from "@/native/stash";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";

const POLL_MS = 2500;

type Filter = "all" | "downloading" | "done" | "imported" | "attention";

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
};

function statusVariant(row: DownloadRow): string {
  if (row.status === "downloading" || row.status === "importing") return "info";
  if (row.status === "done" || row.status === "imported") return "success";
  if (row.status === "error") return "danger";
  return "secondary";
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

function errorText(row: DownloadRow): string {
  if (row.error === "missing") return t("dp.dl.errorMissing");
  return row.error || t("dp.dl.errorGeneric");
}

function Row(props: {
  row: DownloadRow;
  /** The row changed (a removal or a queued import): re-read the ledger. */
  onChanged(): void;
}): unknown {
  const row = props.row;
  const parts = keyParts(row.scene_key);
  // Once the import has linked a library scene, that is the page to open;
  // before that, the source's own scene page is the only address known.
  const href = row.local_id
    ? appUrl(`/scenes/${encodeURIComponent(row.local_id)}`)
    : parts.endpoint && parts.sceneId
      ? `${boxWebBase(parts.endpoint)}/scenes/${encodeURIComponent(parts.sceneId)}`
      : "";
  const percent = Math.round(Math.max(0, Math.min(1, row.progress)) * 100);
  const speed = speedText(row.dlspeed);
  const eta = etaText(row.eta);
  const remove = (): void => {
    clearDownload(row.scene_key)
      .then(() => {
        toast(t("dp.dl.stoppedToast"));
        props.onChanged();
      })
      .catch(() => toast(t("dp.dl.stopFailed"), { variant: "danger" }));
  };
  const startImport = (): void => {
    runPluginTask("Import", { scene_key: row.scene_key })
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
      <div className="sdl-dl-main">
        <div className="sdl-dl-title" title={row.title || row.scene_key}>
          {row.title || parts.sceneId || row.scene_key}
        </div>
        <div className="sdl-dl-meta">
          {providerName(row.provider)}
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
              {row.error ? errorText(row) : t("dp.dl.awaitingImport")}
            </span>
          ) : null}
          {row.status === "importing" ? (
            <span className="sdl-dl-note">{t("dp.dl.importingHint")}</span>
          ) : null}
          {row.status === "error" ? (
            <span className="sdl-dl-note">{errorText(row)}</span>
          ) : null}
          {row.status === "untracked" ? (
            <span className="sdl-dl-note">{t("dp.dl.untrackedHint")}</span>
          ) : null}
        </div>
      </div>
      <div className="sdl-dl-actions">
        {row.status === "done" ? (
          <Button size="sm" variant="primary" onClick={startImport}>
            {t("dp.dl.importNow")}
          </Button>
        ) : null}
        {href ? (
          <Button
            as="a"
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            size="sm"
            variant="secondary"
            title={t("dp.dl.openScene")}
          >
            {t("dp.dl.openScene")}
          </Button>
        ) : null}
        <Button size="sm" variant="secondary" onClick={remove}>
          {t("dp.dl.stopTracking")}
        </Button>
      </div>
    </div>
  );
}

/** The provider's name as a reader knows it, not the settings slug. */
function providerName(provider: string): string {
  if (provider === "qbittorrent") return "qBittorrent";
  if (provider === "transmission") return "Transmission";
  return provider || t("dp.dl.unknownProvider");
}

export function DownloadsView(): unknown {
  const [rows, setRows] = React.useState<DownloadRow[] | null>(null);
  const [filter, setFilter] = React.useState<Filter>("all");

  const load = React.useCallback((): void => {
    listDownloads()
      .then((next) => setRows(next))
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

  return (
    <div className="sdl-dl">
      <div className="sdl-dl-head">
        <h2>{t("dp.nav.downloads")}</h2>
        <span className="sdl-dl-summary">
          {t("dp.dl.summary", {
            downloading: counts.downloading,
            done: counts.done,
            imported: counts.imported,
            attention: counts.attention,
          })}
        </span>
      </div>
      <div className="sdl-dl-filters">
        {filters.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={"sdl-dl-filter" + (entry.id === filter ? " on" : "")}
            onClick={() => setFilter(entry.id)}
          >
            {entry.label}
            <span className="sdl-dl-count">{counts[entry.id]}</span>
          </button>
        ))}
      </div>
      {rows === null ? (
        <LoadingIndicator />
      ) : shown.length === 0 ? (
        <div className="sdl-dl-empty">
          {all.length === 0 ? t("dp.dl.empty") : t("dp.dl.emptyFilter")}
        </div>
      ) : (
        <div className="sdl-dl-card">
          {shown.map((row) => (
            <Row key={row.scene_key} row={row} onChanged={load} />
          ))}
        </div>
      )}
    </div>
  );
}
