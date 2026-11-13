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
import { Button, FormControl, Spinner } from "@/native/stash";
import { React } from "@/ui/react";
import { PathPicker } from "./path-picker";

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

/** The sentence for a probe answer. */
function resultText(result: PathProbeResult): { text: string; ok: boolean } {
  if (result.ok && result.warning === "not_in_library") {
    return {
      text: t("dp.path.notInLibrary", {
        path: result.stash_path ?? "",
        stashes: (result.stashes ?? []).join(" / ") || "—",
      }),
      ok: false,
    };
  }
  if (result.ok) {
    return {
      text: t("dp.path.ok", {
        from: result.downloader_path ?? "",
        to: result.stash_path ?? "",
      }),
      ok: true,
    };
  }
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
  const [draft, setDraft] = React.useState(props.stashPath);
  const [picking, setPicking] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [result, setResult] = React.useState<PathProbeResult | null>(null);

  React.useEffect(() => {
    setDraft(props.stashPath);
  }, [props.stashPath, props.provider]);

  const test = (): void => {
    const target = draft.trim();
    if (!target) {
      setResult({ error: "needs_path" });
      return;
    }
    setTesting(true);
    setResult(null);
    probeDownloadPath(target)
      .then((next) => {
        setResult(next);
        // A mapping that the import cannot scan with is not saved: the row
        // names the library problem instead.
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
      .catch((error: unknown) =>
        setResult({ error: "failed", detail: pluginErrorMessage(error) })
      )
      .finally(() => setTesting(false));
  };

  const sentence = result ? resultText(result) : null;

  return (
    <div className="sdl-import-path">
      <div className="sdl-import-row">
        <FormControl
          className="input-control sdl-import-input"
          type="text"
          value={draft}
          placeholder={t("dp.settings.importMapStash")}
          onChange={(event: Event) => {
            setDraft((event.target as HTMLInputElement).value);
            setResult(null);
          }}
          onBlur={() => props.onSave(toKey, draft.trim())}
        />
        <Button variant="secondary" onClick={() => setPicking(true)}>
          {t("dp.settings.importMapPick")}
        </Button>
        <Button variant="primary" disabled={testing} onClick={test}>
          {testing ? (
            <Spinner animation="border" size="sm" role="status" />
          ) : (
            t("dp.settings.importMapTest")
          )}
        </Button>
      </div>
      {props.mappedFrom && props.stashPath ? (
        <div className="sdl-import-mapped">
          {t("dp.path.saved", {
            from: props.mappedFrom,
            to: props.stashPath,
          })}
        </div>
      ) : null}
      {sentence ? (
        <div
          className={
            "sdl-import-result" + (sentence.ok ? " is-ok" : " is-error")
          }
        >
          {sentence.text}
        </div>
      ) : null}
      {picking ? (
        <PathPicker
          start={draft}
          onClose={() => setPicking(false)}
          onPick={(path) => {
            setDraft(path);
            props.onSave(toKey, path);
            setPicking(false);
            setResult(null);
          }}
        />
      ) : null}
    </div>
  );
}
