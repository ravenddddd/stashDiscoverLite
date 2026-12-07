// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * One result row: the release, its discount badge, and the copy, source-link
 * and push actions.
 *
 * A push is locked by the scene's live download row — one download per scene —
 * while search, copy and the source link keep working. The badge's colour is a
 * continuous ramp from full price to free, so a row's discount reads at a
 * glance without a legend.
 */
import { pluginErrorMessage, runPluginOp } from "@/api/plugin-op";
import { type DownloadRow } from "@/api/downloads";
import { DISCOVER_PATH } from "@/constants";
import {
  downloadProfiles,
  resolveDownloadProfile,
} from "@/config/download-profiles";
import { relativeAge } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import {
  Badge,
  Button,
  Icon,
  Spinner,
  faDownload,
  faLink,
} from "@/native/stash";
import copyTextToClipboard from "copy-text-to-clipboard";
import { React } from "@/ui/react";
import { toast } from "@/ui/toast";
import { Tip } from "@/ui/tip";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { DownloadChoiceDialog } from "../actions/download-choice";
import { type ColumnKey } from "./advanced/columns";
import { type SearchResource } from "./state";

function CopyMagnetButton(props: { magnet: string }): unknown {
  const [copied, setCopied] = React.useState(false);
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
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        <Icon icon={faLink} />
      </Button>
    </Tip>
  );
}

/** The statuses that do not lock: a failed or lost download may be retried. */
const RETRYABLE_DOWNLOAD = new Set<string>(["error", "unknown"]);

/** The catalog key of the label a locked push shows. */
function lockedLabelKey(status: string): string {
  if (status === "downloading")
    return "sdl.dialog.search.push.locked.downloading";
  if (status === "done" || status === "importing")
    return "sdl.dialog.search.push.locked.done";
  if (status === "imported") return "sdl.dialog.search.push.locked.imported";
  return "sdl.dialog.search.push.locked.untracked";
}

function PushButton(props: {
  magnet?: string | null;
  link?: string | null;
  title?: string | null;
  /** The downloader this panel is using, for this push only. */
  downloader: string;
  /** The scene the push is for; a push without one is not tracked. */
  scene: { endpoint: string; sceneId: string; code: string } | null;
  /** The scene's ledger row, when it already has a download. */
  download: DownloadRow | null;
  /** The push landed: the panel re-reads the row. */
  onPushed(): void;
}): unknown {
  const [state, setState] = React.useState<"idle" | "pushing" | "ok" | "err">(
    "idle"
  );
  const [choosing, setChoosing] = React.useState(false);
  const settings = usePluginSettings();
  const profiles = downloadProfiles(settings);
  const resolved = resolveDownloadProfile(
    settings,
    props.scene?.endpoint ?? ""
  );
  const push = (profileId?: string) => {
    if (state !== "idle" && state !== "err") return;
    setState("pushing");
    runPluginOp<{ downloader?: string; tracked?: boolean }>({
      mode: "push_download",
      magnet: props.magnet ?? "",
      link: props.link ?? "",
      endpoint: props.scene?.endpoint ?? "",
      scene_id: props.scene?.sceneId ?? "",
      title: props.title ?? "",
      code: props.scene?.code ?? "",
      profile_id: profileId ?? "",
      downloader: props.downloader,
    }).then(
      (result: { downloader?: string } | null | undefined) => {
        setState("ok");
        const name = String(result?.downloader || "");
        toast(
          t(
            "sdl.dialog.search.push.succeeded",
            name ? { downloader: name } : undefined
          )
        );
        props.onPushed();
        setTimeout(() => setState("idle"), 2500);
      },
      (error: unknown) => {
        setState("err");
        toast(
          t("sdl.dialog.search.push.failed", {
            message: pluginErrorMessage(error),
          }),
          {
            variant: "danger",
          }
        );
        setTimeout(() => setState("idle"), 3000);
      }
    );
  };
  const onClick = () => push();

  // One download per scene: a live row locks the push, while search, copy and
  // the source link keep working. The status becomes a button to the downloads
  // page; it spins while the download or import is actually running.
  if (props.download && !RETRYABLE_DOWNLOAD.has(props.download.status)) {
    const status = props.download.status;
    const locked = t(lockedLabelKey(status));
    const busy = status === "downloading" || status === "importing";
    return (
      <Tip label={locked}>
        <Button
          size="sm"
          variant="secondary"
          className="sdl-push-locked"
          aria-label={locked}
          onClick={() => {
            // The downloads view is its own page; the dialog goes with it.
            window.location.assign(appUrl(`${DISCOVER_PATH}/downloads`));
          }}
        >
          {busy ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            <Icon icon={faDownload} />
          )}
        </Button>
      </Tip>
    );
  }

  const label =
    state === "pushing"
      ? t("sdl.dialog.search.push.pushing")
      : state === "ok"
        ? t("sdl.dialog.search.push.pushed")
        : state === "err"
          ? t("sdl.dialog.search.push.failedLabel")
          : t("sdl.dialog.search.push.action");
  const variant =
    state === "ok" ? "success" : state === "err" ? "danger" : "primary";

  return (
    <>
      <span className="sdl-push-split">
        <Tip label={label}>
          <Button
            size="sm"
            variant={variant}
            disabled={state === "pushing"}
            aria-label={label}
            className="sdl-push-main"
            onClick={onClick}
          >
            <Icon icon={faDownload} />
          </Button>
        </Tip>
        <Button
          size="sm"
          variant={variant}
          className="sdl-push-caret"
          aria-label={t("dp.download.pushTitle")}
          onClick={() => setChoosing(true)}
        >
          ▾
        </Button>
      </span>
      {choosing ? (
        <DownloadChoiceDialog
          profiles={profiles}
          initialId={resolved.profile?.id ?? ""}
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
  /** The scene every result in this panel belongs to. */
  scene: { endpoint: string; sceneId: string; code: string } | null;
  /** The scene's download, when it already has one. */
  download: DownloadRow | null;
  onPushed(): void;
}): unknown {
  const res = props.res;
  const shows = (key: ColumnKey) => !props.hiddenColumns.includes(key);
  const title = res.title || "";
  const source = res.indexer || res.tracker || "";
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
            downloader={props.downloader}
            scene={props.scene}
            download={props.download}
            onPushed={props.onPushed}
          />
        ) : null}
      </td>
    </tr>
  );
}
