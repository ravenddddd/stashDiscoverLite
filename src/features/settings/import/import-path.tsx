// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The import path mapping, one pair per downloader.
 *
 * The downloader reports the folder in *its* namespace and Stash scans in
 * *its* own; containers usually mount the same NAS folder under different
 * names. The test writes a marker into the folder picked here (Stash's view),
 * asks the downloader to list its save path, and saves the pair when the
 * marker comes back — that is the only way to prove the two are the same
 * folder. Transmission has no listing call, so its pair is entered by hand.
 */
import { pluginErrorMessage } from "@/api/plugin-op";
import { probeDownloadPath, type PathProbeResult } from "@/api/path-probe";
import { t } from "@/lib/i18n";
import { toast } from "@/ui/toast";
import {
  Badge,
  Button,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  Spinner,
} from "@/native/stash";
import { React } from "@/ui/react";
import { PathPicker } from "../sources/path-picker";

/** The settings keys each provider's mapping is stored under. */
const QB_KEYS: [string, string] = [
  "qbittorrentImportFrom",
  "qbittorrentImportTo",
];
const KEYS: Record<string, [string, string]> = {
  qbittorrent: QB_KEYS,
  transmission: ["transmissionImportFrom", "transmissionImportTo"],
};

function keysFor(provider: string): [string, string] {
  return KEYS[provider] ?? QB_KEYS;
}

/** The sentence for a probe answer; a clean success needs none. */
export function resultText(
  result: PathProbeResult
): { text: string; ok: boolean } | null {
  if (result.ok && result.warning === "not_in_library") {
    return {
      text: t("dp.path.notInLibrary", {
        path: result.stash_path ?? "",
        stashes: (result.stashes ?? []).join(" / ") || "—",
      }),
      ok: false,
    };
  }
  // A clean pass is already visible: the tag turns 已保存 and the pair is on
  // the row. Saying it again in a sentence only adds noise.
  if (result.ok) return null;
  const path = result.stash_path ?? "";
  switch (result.error) {
    case "missing":
      return { text: t("dp.path.missing", { path }), ok: false };
    case "not_dir":
      return { text: t("dp.path.notDir", { path }), ok: false };
    case "no_write":
      return { text: t("dp.path.noWrite", { path }), ok: false };
    case "not_visible":
      return {
        text: t("dp.path.notVisible", {
          from: result.downloader_path ?? "",
          path,
        }),
        ok: false,
      };
    case "unsupported":
      return {
        text: t("dp.path.unsupported", { provider: result.provider ?? "" }),
        ok: false,
      };
    case "needs_path":
      return { text: t("dp.path.needsPath"), ok: false };
    case "not_configured":
      return { text: t("dp.path.notConfigured"), ok: false };
    case "no_downloader_path":
      return { text: t("dp.path.noDownloaderPath"), ok: false };
    case "unreachable":
      return {
        text: t("dp.path.unreachable", { detail: result.detail ?? "" }),
        ok: false,
      };
    default:
      return {
        text: t("dp.path.failed", { detail: result.detail ?? "" }),
        ok: false,
      };
  }
}

export function ImportPathSetting(props: {
  /** The downloader whose pair this is; switching the type switches the pair. */
  provider: string;
  /** The saved Stash-side folder for this provider. */
  stashPath: string;
  /** The saved downloader-side prefix, for the "already mapped" line. */
  mappedFrom: string;
  onSave(key: string, value: unknown): void;
}): unknown {
  const [fromKey, toKey] = keysFor(props.provider);
  const [picking, setPicking] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [result, setResult] = React.useState<PathProbeResult | null>(null);

  const target = props.stashPath.trim();

  /** Answers go to a toast: the row itself only carries the state tag. */
  const announce = (next: PathProbeResult): void => {
    const sentence = resultText(next);
    if (sentence) toast(sentence.text, { variant: "danger" });
  };

  /**
   * `skip` saves the pair without the marker: a Stash that cannot write to
   * the folder cannot take it, and the reader should still be able to save.
   */
  const test = (skip = false): void => {
    setAsking(false);
    if (!target) {
      const sentence = resultText({ error: "needs_path" });
      if (sentence) toast(sentence.text, { variant: "danger" });
      return;
    }
    setTesting(true);
    setResult(null);
    (skip
      ? probeDownloadPath(target, { skipTest: true })
      : probeDownloadPath(target)
    )
      .then((next) => {
        setResult(next);
        announce(next);
        // A mapping that the import cannot scan with is not saved: the tag
        // and the toast name the library problem instead.
        if (
          next.ok &&
          !next.warning &&
          next.downloader_path &&
          next.stash_path
        ) {
          props.onSave(fromKey, next.downloader_path);
          props.onSave(toKey, next.stash_path);
        }
      })
      .catch((error: unknown) => {
        const next = {
          error: "failed",
          detail: pluginErrorMessage(error),
        } as PathProbeResult;
        setResult(next);
        announce(next);
      })
      .finally(() => setTesting(false));
  };
  // What the tag in front of the pair says: a failed test outranks an old
  // saved pair, because it is the thing the reader has to look at.
  const state = testing
    ? "testing"
    : result && !result.ok
      ? "failed"
      : props.mappedFrom && props.stashPath
        ? "saved"
        : "missing";
  const STATE: Record<string, { variant: string; key: string }> = {
    testing: { variant: "info", key: "dp.path.stateTesting" },
    failed: { variant: "danger", key: "dp.path.stateFailed" },
    saved: { variant: "success", key: "dp.path.stateSaved" },
    missing: { variant: "secondary", key: "dp.path.stateMissing" },
  };

  return (
    <div className="sdl-import-path">
      <div className="sdl-import-row">
        <Badge variant={STATE[state]?.variant}>
          {t(STATE[state]?.key ?? "dp.path.stateMissing")}
        </Badge>
        <span
          className="sdl-import-target"
          title={`${props.mappedFrom || "—"} → ${props.stashPath || "—"}`}
        >
          {props.mappedFrom || "—"} → {props.stashPath || "—"}
        </span>
        <Button variant="secondary" onClick={() => setPicking(true)}>
          {t("dp.settings.importMapPick")}
        </Button>
        <Button
          variant="primary"
          disabled={testing || !target}
          onClick={() => setAsking(true)}
        >
          {testing ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            t("dp.settings.importMapTest")
          )}
        </Button>
      </div>
      {asking ? (
        <Modal
          show
          onHide={() => setAsking(false)}
          centered
          className="sdl-path-picker"
        >
          <ModalHeader
            closeButton
            closeLabel={t("dp.pick.close")}
            onHide={() => setAsking(false)}
          >
            <ModalTitle>{t("dp.path.testTitle")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <p>{t("dp.path.testNote")}</p>
          </ModalBody>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setAsking(false)}>
              {t("dp.pick.cancel")}
            </Button>
            <Button variant="secondary" onClick={() => test(true)}>
              {t("dp.path.testSkip")}
            </Button>
            <Button variant="primary" onClick={() => test(false)}>
              {t("dp.path.testRun")}
            </Button>
          </ModalFooter>
        </Modal>
      ) : null}
      {picking ? (
        <PathPicker
          start={target}
          onClose={() => setPicking(false)}
          onPick={(path) => {
            // Clearing removes the whole pair; half a mapping converts nothing.
            props.onSave(toKey, path);
            if (!path) props.onSave(fromKey, "");
            setPicking(false);
            setResult(null);
          }}
        />
      ) : null}
    </div>
  );
}
