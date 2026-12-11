/**
 * One result row: the release, its discount badge, and the copy, source-link
 * and push actions.
 *
 * A push is locked by the scene's live download row — one download per scene —
 * while search, copy and the source link keep working. The badge's colour is a
 * continuous ramp from full price to free, so a row's discount reads at a
 * glance without a legend.
 */
import { pluginErrorMessage } from "@/api/plugin-op";
import { pushDownload } from "@/api/push";
import { type DownloadRow } from "@/api/downloads";
import { DISCOVER_PATH } from "@/constants";
import { downloadStatusKey, isActiveDownload } from "@/config/download-status";
import { type DownloadProfile } from "@/config/download-profiles";
import { sceneDownloadsPath } from "@/data/downloads-address";
import { relativeAge } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import {
  Badge,
  Button,
  Icon,
  Spinner,
  faCheckCircle,
  faDownload,
  faLink,
} from "@/native/stash";
import copyTextToClipboard from "copy-text-to-clipboard";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import { Tip } from "@/ui/tip";
import { DownloadChoiceDialog } from "../actions/download-choice";
import { type ColumnKey } from "./advanced/columns";
import { type SearchResource } from "./state";

function CopyMagnetButton(props: { magnet: string }): unknown {
  const [copied, setCopied] = React.useState(false);
  const resetTimer = React.useRef<number | null>(null);
  React.useEffect(
    () => () => {
      if (resetTimer.current !== null) {
        window.clearTimeout(resetTimer.current);
      }
    },
    []
  );
  const label = t("sdl.dialog.search.results.action.copyMagnet");
  return (
    <Tip label={label}>
      <Button
        size="sm"
        variant={copied ? "success" : "secondary"}
        aria-label={label}
        onClick={() => {
          if (!copyTextToClipboard(props.magnet)) {
            toast(
              t("sdl.general.failed", {
                subject: t("sdl.dialog.search.results.action.copyMagnet"),
                message: t("sdl.dialog.search.results.action.writeFailed"),
              }),
              { variant: "danger" }
            );
            return;
          }
          setCopied(true);
          if (resetTimer.current !== null) {
            window.clearTimeout(resetTimer.current);
          }
          resetTimer.current = window.setTimeout(() => {
            resetTimer.current = null;
            setCopied(false);
          }, 2000);
        }}
      >
        <Icon icon={faLink} />
      </Button>
    </Tip>
  );
}

/** The statuses that do not lock: a failed or lost download may be retried. */
const RETRYABLE_DOWNLOAD = new Set<string>(["error", "unknown"]);

/** The push button's state; a failure keeps the sentence it will show. */
type PushState =
  | { kind: "idle" }
  | { kind: "pushing" }
  | { kind: "err"; label: string };

function PushButton(props: {
  magnet?: string | null;
  link?: string | null;
  title?: string | null;
  /** The release's indexer, recorded on the ledger row. */
  indexer: string;
  /** The manager that answered this search (jackett/prowlarr/torznab). */
  indexerType: string;
  /** The downloader this panel is using, for this push only. */
  downloader: string;
  /** The panel's policy set, shared by every row. */
  profiles: readonly DownloadProfile[];
  /** The policy the source resolves to before the reader picks one. */
  initialProfileId: string;
  /** The scene the push is for; a push without one is not tracked. */
  scene: { endpoint: string; sceneId: string; code: string } | null;
  /** The scene's ledger row, when it already has a download. */
  download: DownloadRow | null;
  /** The push landed: the panel re-reads the row. */
  onPushed(): Promise<void> | void;
}): unknown {
  const [state, setState] = React.useState<PushState>({ kind: "idle" });
  const [choosing, setChoosing] = React.useState(false);
  const push = (profileId?: string) => {
    if (state.kind === "pushing") return;
    setState({ kind: "pushing" });
    pushDownload({
      magnet: props.magnet,
      link: props.link,
      endpoint: props.scene?.endpoint,
      sceneId: props.scene?.sceneId,
      title: props.title,
      code: props.scene?.code,
      indexer: props.indexer,
      indexerType: props.indexerType,
      profileId,
      downloader: props.downloader,
    }).then(
      (result: { downloader?: string } | null | undefined) => {
        const name = String(result?.downloader || "");
        toast(
          t(
            "sdl.dialog.search.push.succeeded",
            name ? { downloader: name } : undefined
          )
        );
        // Stay disabled until the ledger re-read lands: the row's own status
        // then takes over, and a second click cannot push in the meantime.
        void Promise.resolve(props.onPushed()).finally(() => {
          setState({ kind: "idle" });
        });
      },
      (error: unknown) => {
        // The sentence is the tip and the toast at once, and stays until the
        // next press — which is the retry, so no timer can race it.
        const failure = t("sdl.general.failed", {
          subject: t("sdl.dialog.search.push.action"),
          message: pluginErrorMessage(error),
        });
        setState({ kind: "err", label: failure });
        toast(failure, { variant: "danger" });
      }
    );
  };
  const onClick = () => push();

  // One download per scene: a live row locks the push, while search, copy and
  // the source link keep working. The status becomes a button to the downloads
  // page; it spins while the download or import is actually running.
  if (props.download && !RETRYABLE_DOWNLOAD.has(props.download.status)) {
    const row = props.download;
    const status = row.status;
    const locked = t(downloadStatusKey(status));
    const busy = isActiveDownload(status);
    // A download-only policy is final at `done`; an importing one finishes at
    // `imported`. Either way the icon says the resource is in hand.
    const completed =
      status === "imported" || (status === "done" && !row.import_enabled);
    return (
      <Tip label={locked}>
        <Button
          size="sm"
          variant="secondary"
          className="sdl-push-locked"
          aria-label={locked}
          onClick={() => {
            // The downloads view is its own page; the dialog goes with it,
            // narrowed to this scene by the toolbar's own search.
            const scene = props.scene;
            window.location.assign(
              appUrl(
                scene
                  ? sceneDownloadsPath(scene.endpoint, scene.sceneId)
                  : `${DISCOVER_PATH}/downloads`
              )
            );
          }}
        >
          {busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : completed ? (
            <Icon icon={faCheckCircle} />
          ) : (
            <Icon icon={faDownload} />
          )}
        </Button>
      </Tip>
    );
  }

  const pushing = state.kind === "pushing";
  const label = pushing
    ? t("sdl.dialog.search.push.pushing")
    : state.kind === "err"
      ? state.label
      : t("sdl.dialog.search.push.action");
  const variant = state.kind === "err" ? "danger" : "primary";

  return (
    <>
      <span className="sdl-push-split">
        <Tip label={label}>
          <Button
            size="sm"
            variant={variant}
            disabled={pushing}
            aria-label={label}
            className="sdl-push-main"
            onClick={onClick}
          >
            {pushing ? (
              <Spinner animation="border" size="sm" role="status" />
            ) : (
              <Icon icon={faDownload} />
            )}
          </Button>
        </Tip>
        <Button
          size="sm"
          variant={variant}
          className="sdl-push-caret"
          disabled={pushing}
          aria-label={t("sdl.dialog.download")}
          onClick={() => setChoosing(true)}
        >
          ▾
        </Button>
      </span>
      {choosing ? (
        <DownloadChoiceDialog
          profiles={props.profiles}
          initialId={props.initialProfileId}
          provider={props.downloader}
          onPick={(id) => {
            setChoosing(false);
            push(id);
          }}
          onClose={() => setChoosing(false)}
        />
      ) : null}
    </>
  );
}

/**
 * The badge's continuous red→amber→green ramp. `factor` is Torznab's
 * downloadvolumefactor clamped to 0..1 (1 = full price); lightness and
 * saturation stay fixed so white text keeps its contrast across the range.
 */
function badgeBackground(factor: number): string {
  const discount = 1 - factor;
  const hue =
    discount <= 0.5 ? 10 + discount * 60 : 40 + (discount - 0.5) * 210;
  return `hsl(${Math.round(hue)}, 42%, 45%)`;
}

/** One result, as a row of Stash's native striped table list. */
export function ResultRow(props: {
  res: SearchResource;
  hiddenColumns: ColumnKey[];
  /** The downloader switch: off means there is nowhere to push to. */
  downloaderOn: boolean;
  /** The downloader this panel is using, for this push only. */
  downloader: string;
  /** The panel's policy set and the source's default policy. */
  profiles: readonly DownloadProfile[];
  initialProfileId: string;
  /** The scene every result in this panel belongs to. */
  scene: { endpoint: string; sceneId: string; code: string } | null;
  /** The manager that answered this search (jackett/prowlarr/torznab). */
  indexerType: string;
  /** The scene's download, when it already has one. */
  download: DownloadRow | null;
  onPushed(): Promise<void> | void;
}): unknown {
  const res = props.res;
  const shows = (key: ColumnKey) => !props.hiddenColumns.includes(key);
  const title = res.title || "";
  const source = res.indexer || "";
  const seeders =
    typeof res.seeders === "number" && res.seeders >= 0 ? res.seeders : "";
  const leechers =
    typeof res.leechers === "number" && res.leechers >= 0 ? res.leechers : "";
  const volume = res.download_volume;
  const known = typeof volume === "number" && volume >= 0;
  const factor = known ? Math.min(1, volume) : null;
  const discount =
    factor === null
      ? 0
      : factor === 0
        ? 100
        : factor < 1
          ? Math.min(99, Math.max(1, Math.round((1 - factor) * 100)))
          : 0;

  return (
    <tr className="sdl-search-item">
      {shows("badge") ? (
        <td className="sdl-search-badge-cell">
          {factor === null ? (
            <Badge
              variant="secondary"
              className="sdl-search-badge sdl-search-badge-unknown"
            >
              ???
            </Badge>
          ) : (
            <Badge
              className="sdl-search-badge"
              style={{ backgroundColor: badgeBackground(factor) }}
            >
              {discount === 0 ? "100%" : `-${discount}%`}
            </Badge>
          )}
        </td>
      ) : null}
      <td className="sdl-search-item-title" title={res.title || ""}>
        {title}
      </td>
      {shows("indexer") ? (
        <td className="sdl-search-item-indexer" title={source}>
          {source}
        </td>
      ) : null}
      {shows("age") ? (
        <td className="text-end sdl-search-item-age">
          {relativeAge(res.pub_date) || "—"}
        </td>
      ) : null}
      {shows("size") ? (
        <td className="text-end sdl-search-item-size">
          {res.size_human || ""}
        </td>
      ) : null}
      {shows("seeders") ? (
        <td className="text-end sdl-search-item-seeders">{seeders}</td>
      ) : null}
      {shows("leechers") ? (
        <td className="text-end sdl-search-item-leechers">{leechers}</td>
      ) : null}
      <td className="sdl-search-item-actions">
        {res.magnet ? <CopyMagnetButton magnet={res.magnet} /> : null}
        {!res.magnet && res.link ? (
          <Tip label={t("sdl.dialog.search.results.action.openLink")}>
            <Button
              as="a"
              href={res.link}
              target="_blank"
              rel="noopener noreferrer"
              size="sm"
              variant="secondary"
              aria-label={t("sdl.dialog.search.results.action.openLink")}
            >
              <Icon icon={faLink} />
            </Button>
          </Tip>
        ) : null}
        {props.downloaderOn && (res.magnet || res.link) ? (
          <PushButton
            magnet={res.magnet}
            link={res.link}
            title={res.title}
            indexer={source}
            indexerType={props.indexerType}
            downloader={props.downloader}
            profiles={props.profiles}
            initialProfileId={props.initialProfileId}
            scene={props.scene}
            download={props.download}
            onPushed={props.onPushed}
          />
        ) : null}
      </td>
    </tr>
  );
}
