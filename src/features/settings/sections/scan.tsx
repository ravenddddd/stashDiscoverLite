// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * What a finished download does: the scan that adds it to the library, and
 * the metadata the source is allowed to write once it is there.
 *
 * The card above the rows is the worker those rows depend on: it polls the
 * downloader and runs the imports, so a download's progress and a manual scan
 * are both its business. It has no switch — only a status and, when it stopped,
 * a way to bring it back.
 */
import { settingFlag } from "@/config/plugin-settings";
import { runPluginOp } from "@/api/plugin-op";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { Button } from "@/native/stash";
import { Setting, SettingSection } from "../fields/setting-section";
import { ImportIdentifySetting } from "../import/import-identify";
import {
  GenerateOptionsSetting,
  ScanOptionsSetting,
} from "../import/media-options";
import { Switch } from "./controls";
import { useSettingsForm } from "./form";

interface WorkerStatus {
  running?: boolean;
  pid?: number | null;
}

/** The media worker's row: what it is doing, and a restart when it stopped. */
function MediaWorkerRow(): unknown {
  const [worker, setWorker] = React.useState<WorkerStatus | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(() => {
    runPluginOp<WorkerStatus>({
      mode: "store",
      op: "media.daemon",
      payload: { action: "status" },
    })
      .then((value) => {
        setWorker(value ?? null);
      })
      .catch(() => setWorker(null));
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  // A page load starts the worker just after this row asks for its status, so
  // an update can briefly read "stopped". One delayed re-read hides that; there
  // is no polling, since every status call is a plugin process of its own.
  React.useEffect(() => {
    if (worker?.running) return;
    const timer = window.setTimeout(load, 2000);
    return () => window.clearTimeout(timer);
  }, [worker?.running, load]);

  const restart = (): void => {
    setBusy(true);
    runPluginOp({
      mode: "store",
      op: "media.daemon",
      payload: { action: "start" },
    })
      .then(() => load())
      .catch(() => undefined)
      .finally(() => setBusy(false));
  };

  return (
    <Setting heading={t("dp.scan.worker")} sub={t("dp.scan.workerHint")}>
      <span className="sdl-dp-setting-controls">
        <span className="sdl-dp-syncstate">
          {worker?.running
            ? t("dp.sync.running", { pid: worker.pid ?? "?" })
            : t("dp.sync.stopped")}
        </span>
        {worker?.running ? null : (
          <Button
            variant="secondary"
            className="sdl-media-restart"
            disabled={busy}
            onClick={restart}
          >
            {t("dp.scan.workerRestart")}
          </Button>
        )}
      </span>
    </Setting>
  );
}

export function ScanSettingsSection(): unknown {
  const { settings, save, note } = useSettingsForm();

  return (
    <SettingSection heading={t("dp.settings.scanSection")}>
      {/* The worker is the first row of the card, not a card of its own: the
          rows below are what it makes happen. */}
      <MediaWorkerRow />
      <Setting
        heading={t("dp.settings.autoScan")}
        sub={t("dp.settings.autoScanHint")}
      >
        <span className="sdl-dp-setting-controls">
          <ScanOptionsSetting />
          <Switch
            id="sdl-dp-auto-scan"
            checked={settingFlag(settings.autoScan)}
            onChange={(on) => save("autoScan", on)}
          />
        </span>
      </Setting>
      <Setting
        heading={t("dp.settings.importMetadata")}
        sub={t("dp.settings.importMetadataHint")}
      >
        <span className="sdl-dp-setting-controls">
          {/* The identify options are this row's policy: they say what the
              scan is allowed to write. */}
          <ImportIdentifySetting />
          <Switch
            id="sdl-dp-import-metadata"
            checked={settingFlag(settings.importMetadata)}
            onChange={(on) => save("importMetadata", on)}
          />
        </span>
      </Setting>
      <Setting
        heading={t("dp.settings.matchAliases")}
        sub={t("dp.settings.matchAliasesHint")}
      >
        <span className="sdl-dp-setting-controls">
          <Switch
            id="sdl-dp-import-match-aliases"
            checked={settingFlag(settings.importMatchAliases, true)}
            disabled={!settingFlag(settings.importMetadata)}
            onChange={(on) => save("importMatchAliases", on)}
          />
        </span>
      </Setting>
      <Setting
        heading={t("dp.settings.importGenerate")}
        sub={t("dp.settings.importGenerateHint")}
      >
        <span className="sdl-dp-setting-controls">
          <GenerateOptionsSetting />
          <Switch
            id="sdl-dp-import-generate"
            checked={settingFlag(settings.importGenerate)}
            onChange={(on) => save("importGenerate", on)}
          />
        </span>
      </Setting>
      {note ? <Setting heading="">{note}</Setting> : null}
    </SettingSection>
  );
}
