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
import { t } from "@/lib/i18n";
import { ageText } from "@/lib/age";
import { React } from "@/ui/react";
import { Button } from "@/native/stash";
import { runPluginTask } from "@/api/catalog";
import { runPluginOp } from "@/api/plugin-op";
import { discoverBridge } from "@/stores/discover-bridge";
import type { BoxLike } from "@/config/boxes";
import { Setting, SettingSection } from "../fields/setting-section";
import { NumberInput } from "../fields/number-input";
import { Switch } from "./controls";

/** `SelectSetting` from Stash: a `Form.Control` rendered as a select. */
export interface WorkerStatus {
  running?: boolean;
  pid?: number | null;
  heartbeat_age_ms?: number | null;
  version_matches?: boolean;
}

export interface SyncStatus {
  at?: number;
  summary?: {
    groups?: number;
    pages?: number;
    rows?: number;
    truncated?: number;
  };
}

export function SyncSection(): unknown {
  const [cfg, setCfg] = React.useState<Record<string, unknown> | null>(null);
  const [worker, setWorker] = React.useState<WorkerStatus | null>(null);
  const [lastSync, setLastSync] = React.useState<number>(0);
  const [summary, setSummary] = React.useState<{
    groups: number;
    pages: number;
    rows: number;
    truncated: number;
  }>({ groups: 0, pages: 0, rows: 0, truncated: 0 });
  const [busy, setBusy] = React.useState("");
  const [note, setNote] = React.useState("");

  const load = React.useCallback(() => {
    readPluginSettings(true)
      .then((value) => {
        setCfg(value);
      })
      .catch(() => {
        setCfg({});
      });
    runPluginOp<WorkerStatus>({
      mode: "store",
      op: "sync.daemon",
      payload: { action: "status" },
    })
      .then((value) => {
        setWorker(value ?? null);
      })
      .catch(() => {
        setWorker(null);
      });
    runPluginOp<SyncStatus>({
      mode: "store",
      op: "sync.status",
      payload: {},
    })
      .then((value) => {
        setLastSync(Number(value?.at ?? 0));
        setSummary({
          groups: Number(value?.summary?.groups ?? 0),
          pages: Number(value?.summary?.pages ?? 0),
          rows: Number(value?.summary?.rows ?? 0),
          truncated: Number(value?.summary?.truncated ?? 0),
        });
      })
      .catch(() => {
        setLastSync(0);
        setSummary({ groups: 0, pages: 0, rows: 0, truncated: 0 });
      });
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const value = cfg ?? {};
  const number = (key: string, fallback: number): number => {
    const raw = value[key];
    const parsed =
      typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const flag = (key: string, fallback: boolean): boolean => {
    const raw = value[key];
    if (typeof raw === "boolean") return raw;
    if (raw === undefined || raw === null || raw === "") return fallback;
    const text = String(raw).trim().toLowerCase();
    return text === "true" || text === "1";
  };

  // A page load starts the process just after this section has asked for its
  // status, so an update can briefly read "on but stopped". One delayed
  // re-read hides that; there is no polling, since every status call is a
  // plugin process of its own.
  const syncOn = flag("syncEnabled", true);
  React.useEffect(() => {
    if (!syncOn || worker?.running) return;
    const timer = window.setTimeout(() => {
      runPluginOp<WorkerStatus>({
        mode: "store",
        op: "sync.daemon",
        payload: { action: "status" },
      })
        .then((status) => setWorker(status ?? null))
        .catch(() => undefined);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [syncOn, worker?.running]);

  const save = (key: string, next: unknown): Promise<void> => {
    return writePluginSetting(key, next)
      .then(() => {
        setCfg((current) => ({ ...(current ?? {}), [key]: next }));
        setNote("");
      })
      .catch(() => {
        setNote(t("dp.sync.saveFailed"));
      });
  };

  /** Queue a pass that ignores the interval; the job queue shows it. */
  const dispatchForceSync = () => {
    setBusy("Sync");
    runPluginTask("Sync", { force: true })
      .then(() => {
        const text = t("dp.sync.taskForceSync");
        setNote(text);
        discoverBridge().toast?.(text);
      })
      .catch((error: unknown) => {
        const text = String((error as Error)?.message || error);
        setNote(text);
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
        runPluginOp({
          mode: "store",
          op: "sync.daemon",
          payload: { action },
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
  const storedDays = number("recentDays", 30);
  const rangeDays = storedDays > 0 ? storedDays : 30;

  // The request limit is per source and per kind; the example keeps the
  // multiplication visible, and only when there is a source to multiply.
  const sourceCount = new Set(
    ((discoverBridge().boxes?.() ?? []) as BoxLike[])
      .map((box) => String(box.endpoint))
      .filter(Boolean)
  ).size;
  const storedLimit = number("syncRequestLimit", 10);
  const requestLimit = storedLimit > 0 ? storedLimit : 10;
  const limitExample = sourceCount
    ? t("dp.sync.maxRequestsExample", {
        sources: sourceCount,
        limit: requestLimit,
        total: sourceCount * 3 * requestLimit,
      })
    : "";

  return (
    <SettingSection heading={t("dp.sync.heading")} sub={t("dp.sync.scopeHint")}>
      <Setting
        heading={t("dp.sync.lastSync")}
        sub={
          summary.groups
            ? [
                t("dp.sync.lastSummary", {
                  requests: summary.pages,
                  rows: summary.rows,
                }),
                summary.truncated ? t("dp.sync.truncated") : "",
              ]
                .filter(Boolean)
                .join("；")
            : undefined
        }
      >
        <span>{ageText(lastSync ? Date.now() - lastSync : null)}</span>
      </Setting>
      <Setting
        heading={t("dp.settings.window")}
        sub={t("dp.settings.windowHint")}
      >
        <NumberInput
          value={String(rangeDays)}
          onApply={(next) => save("recentDays", String(next > 0 ? next : 30))}
          unit={t("dp.unit.days")}
        />
      </Setting>
      <Setting
        heading={t("dp.sync.recentRefresh")}
        sub={t("dp.sync.recentRefreshHint")}
      >
        <NumberInput
          value={String(number("recentRefreshHours", 24))}
          onApply={(next) => save("recentRefreshHours", next)}
          unit={t("dp.unit.hours")}
        />
      </Setting>
      <Setting
        heading={t("dp.sync.maxRequests")}
        sub={[t("dp.sync.maxRequestsHint"), limitExample]
          .filter(Boolean)
          .join("\n")}
      >
        <NumberInput
          value={String(requestLimit)}
          onApply={(next) => save("syncRequestLimit", next)}
          unit={t("dp.unit.requests")}
        />
      </Setting>
      <Setting heading={t("dp.sync.enabled")} sub={t("dp.sync.enabledHint")}>
        <span className="sdl-dp-setting-controls sdl-sync-controls">
          <span className="sdl-dp-syncstate">
            {worker?.running
              ? t("dp.sync.running", { pid: worker.pid ?? "?" })
              : t("dp.sync.stopped")}
          </span>
          <Switch
            id="sdl-dp-sync-enabled"
            checked={flag("syncEnabled", true)}
            disabled={busy !== ""}
            onChange={(on) => daemon(on ? "start" : "stop")}
          />
        </span>
      </Setting>
      <Setting
        heading={t("dp.sync.forceSync")}
        sub={busy ? t("dp.sync.working") : note || t("dp.sync.forceSyncHint")}
      >
        <Button
          variant="primary"
          disabled={busy !== ""}
          onClick={dispatchForceSync}
        >
          {t("dp.sync.forceSyncButton")}
        </Button>
      </Setting>
    </SettingSection>
  );
}
