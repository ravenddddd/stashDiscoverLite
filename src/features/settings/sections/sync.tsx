/**
 * The Discover page's settings, on Stash's settings layout.
 *
 * Stash's settings panels are a `setting-section` (an `h1` and a `Card`) with
 * `setting` rows: a heading and an optional sub-heading on the left, the
 * control on the right. The controls are Bootstrap's own: `Form.Control` for
 * selects and inputs, `Form.Switch` for booleans. The two stylesheet blocks
 * that shape the rows are copied into the plugin's stylesheet, because Stash
 * ships them with the settings route.
 */
import {
  readPluginSettings,
  writePluginSetting,
} from "@/config/plugin-settings";
import {
  settingBool,
  settingNumber,
  settingNumberClamped,
} from "@/config/settings-registry";
import { t, unitWord } from "@/lib/i18n";
import { ageText } from "@/lib/relative-time";
import { React } from "@/ui/react";
import { Button } from "@/native/stash";
import { runPluginTask, syncStatus, type SyncStatus } from "@/api/tasks";
import { syncDaemon, type DaemonStatus } from "@/api/daemon";
import { pluginErrorMessage } from "@/api/plugin-op";
import { discoverBridge } from "@/stores/discover-bridge";
import { Setting, SettingSection } from "../fields/setting-section";
import { NumberInput } from "../fields/number-input";
import { Switch } from "./controls";
import {
  favoriteDoneText,
  ImportFavoritesSection,
  type ImportFavoritesResult,
} from "@/features/settings/import/favorites";
import { toastSaveFailed } from "../save-failure";
import { reloadDatasets } from "./shared";

/** The six counters the settings line reads, all present once a row exists. */
type SummaryCounts = Required<
  Pick<
    NonNullable<SyncStatus["summary"]>,
    "groups" | "attempted" | "failed" | "partial" | "pages" | "rows"
  >
>;

const EMPTY_SUMMARY: SummaryCounts = {
  groups: 0,
  attempted: 0,
  failed: 0,
  partial: 0,
  pages: 0,
  rows: 0,
};

/** The last pass's counts, with the failed and partial groups when there are any. */
function summaryText(summary: SummaryCounts): string | undefined {
  if (!summary.attempted) return undefined;
  let text = t("sdl.settings.sync.lastSync.summary", {
    succeeded: summary.groups,
    attempted: summary.attempted,
    requests: summary.pages,
    rows: summary.rows,
  });
  if (summary.failed) {
    text +=
      " · " +
      t("sdl.settings.sync.lastSync.failed", {
        failed: summary.failed,
      });
    if (summary.partial) {
      text += t("sdl.settings.sync.lastSync.partial", {
        partial: summary.partial,
      });
    }
  }
  return text;
}

export function SyncSection(): unknown {
  const [cfg, setCfg] = React.useState<Record<string, unknown> | null>(null);
  const [worker, setWorker] = React.useState<DaemonStatus | null>(null);
  const [lastSync, setLastSync] = React.useState<number>(0);
  const [summary, setSummary] = React.useState<SummaryCounts>(EMPTY_SUMMARY);
  const [busy, setBusy] = React.useState("");

  const load = React.useCallback(() => {
    readPluginSettings(true)
      .then((value) => {
        setCfg(value);
      })
      .catch(() => {
        setCfg({});
      });
    syncDaemon("status")
      .then((value) => {
        setWorker(value ?? null);
      })
      .catch(() => {
        setWorker(null);
      });
    syncStatus()
      .then((value) => {
        setLastSync(Number(value?.at ?? 0));
        setSummary({
          groups: Number(value?.summary?.groups ?? 0),
          attempted: Number(value?.summary?.attempted ?? 0),
          failed: Number(value?.summary?.failed ?? 0),
          partial: Number(value?.summary?.partial ?? 0),
          pages: Number(value?.summary?.pages ?? 0),
          rows: Number(value?.summary?.rows ?? 0),
        });
      })
      .catch(() => {
        setLastSync(0);
        setSummary(EMPTY_SUMMARY);
      });
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const value = cfg ?? {};
  // Both read the registry's defaults; the page only decides layout.
  const number = (key: "recentDays") => settingNumber(value, key);
  const flag = (key: "syncEnabled"): boolean => settingBool(value, key);

  // A page load starts the process just after this section has asked for its
  // status, so an update can briefly read "on but stopped". One delayed
  // re-read hides that; there is no polling, since every status call is a
  // plugin process of its own.
  const syncOn = flag("syncEnabled");
  React.useEffect(() => {
    if (!syncOn || worker?.running) return;
    const timer = window.setTimeout(() => {
      syncDaemon("status")
        .then((status) => setWorker(status ?? null))
        .catch(() => undefined);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [syncOn, worker?.running]);

  const save = (key: string, next: unknown): Promise<void> => {
    // Answer now: a second click has to read this value, not the stored one,
    // or a quick on/off writes the same value twice.
    setCfg((current) => ({ ...(current ?? {}), [key]: next }));
    return writePluginSetting(key, next).catch((error: unknown) => {
      // The write changed nothing; the stored value answers again, and the
      // caller must not act as though it had landed.
      toastSaveFailed();
      load();
      throw error;
    });
  };

  /** Queue a pass that ignores the interval; the job queue shows it. */
  const dispatchForceSync = () => {
    setBusy("Sync");
    runPluginTask("Sync", { force: true })
      .then(() => {
        const text = t("sdl.settings.sync.forceSync.queued");
        discoverBridge().toast?.(text);
      })
      .catch((error: unknown) => {
        const text = pluginErrorMessage(error);
        discoverBridge().toast?.(text, { variant: "danger" });
      })
      .finally(() => {
        setBusy("");
        load();
      });
  };

  /**
   * Start or stop the resident process, and the one setting that governs it.
   *
   * `syncEnabled` is both the permission to dispatch and the reason a page
   * load keeps the process alive (see `ops/sync_daemon.py`), so the switch,
   * the buttons and the process are one state: each click writes the setting
   * first, then acts, and a stop that the next page load undoes cannot happen.
   */
  const daemon = (action: "start" | "stop") => {
    setBusy(action);
    save("syncEnabled", action === "start")
      .then(() =>
        // The setting landed; a failure here is the process, not the value.
        syncDaemon(action).catch((error: unknown) => {
          discoverBridge().toast?.(
            t("sdl.general.failed", {
              subject: t("sdl.settings.sync.worker"),
              message: pluginErrorMessage(error),
            }),
            { variant: "danger" }
          );
        })
      )
      .catch(() => undefined)
      .finally(() => {
        setBusy("");
        load();
      });
  };

  // There is no unlimited range: zero and junk take the default, the same
  // rule the backend's own setting reader uses.
  const storedDays = number("recentDays");
  const rangeDays = storedDays > 0 ? storedDays : 30;

  return (
    <SettingSection
      heading={t("sdl.settings.section.sync")}
      sub={t("sdl.settings.section.sync.hint")}
    >
      <Setting
        heading={t("sdl.settings.sync.lastSync")}
        sub={summaryText(summary)}
      >
        <span>{ageText(lastSync ? Date.now() - lastSync : null)}</span>
      </Setting>
      <ImportFavoritesSection
        onDone={(result: ImportFavoritesResult) => {
          discoverBridge().toast?.(favoriteDoneText(result));
          reloadDatasets();
        }}
      />
      <Setting
        heading={t("sdl.settings.sync.window")}
        sub={t("sdl.settings.sync.window.hint")}
      >
        <NumberInput
          value={String(rangeDays)}
          onApply={(next) => {
            void save(
              "recentDays",
              settingNumberClamped("recentDays", next)
            ).catch(() => undefined);
          }}
          unit={unitWord(rangeDays, "day")}
        />
      </Setting>
      <Setting
        heading={t("sdl.settings.sync.enabled")}
        sub={t("sdl.settings.sync.enabled.hint")}
      >
        <span className="sdl-dp-setting-controls sdl-sync-controls">
          <span className="sdl-dp-syncstate text-muted">
            {worker?.running
              ? t("sdl.settings.general.worker.running", {
                  pid: worker.pid ?? "?",
                })
              : t("sdl.settings.general.worker.stopped")}
          </span>
          <Switch
            id="sdl-dp-sync-enabled"
            checked={flag("syncEnabled")}
            disabled={busy !== ""}
            onChange={(on) => daemon(on ? "start" : "stop")}
          />
        </span>
      </Setting>
      <Setting
        heading={t("sdl.settings.sync.forceSync")}
        sub={
          busy
            ? t("sdl.settings.sync.forceSync.working")
            : t("sdl.settings.sync.forceSync.hint")
        }
      >
        <Button
          variant="primary"
          disabled={busy !== ""}
          onClick={dispatchForceSync}
        >
          {t("sdl.settings.sync.forceSync.button")}
        </Button>
      </Setting>
    </SettingSection>
  );
}
