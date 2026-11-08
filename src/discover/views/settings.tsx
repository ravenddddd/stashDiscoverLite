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
import { runPluginOp } from "@/api/plugin-op";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { Alert, Button, Card, FormControl, FormSwitch } from "@/native/stash";
import { brandNameWith } from "../bridge";
import { counts, reload as reloadDecisions } from "@/stores/decisions";
import { runPluginTask } from "@/api/catalog";
import { pageActions } from "../context";
import { type BoxLike, resolveSource } from "../data/source";
import {
  DP_LOOKBACK_DEFAULT,
  dpPrefs,
  dpRecentDays,
  dpSetPrefs,
  LS_PREFIX,
  pageState as state,
} from "../state";
import { storePrefsReset } from "../prefs";

/** The latest dataset as the source select reads it. */
interface LatestSource {
  source?: { endpoint?: string; name?: string };
}

/** `SettingSection` from Stash: a heading over a card. */
function SettingSection(props: {
  heading?: string;
  sub?: string;
  children?: unknown;
}): unknown {
  return (
    <div className="setting-section">
      {props.heading ? <h1>{props.heading}</h1> : null}
      {props.sub ? <div className="sub-heading">{props.sub}</div> : null}
      <Card>{props.children}</Card>
    </div>
  );
}

/** `Setting` from Stash: heading on the left, control on the right. */
function Setting(props: {
  heading?: string;
  sub?: string;
  children?: unknown;
}): unknown {
  return (
    <div className="setting">
      <div>
        {props.heading ? <h3>{props.heading}</h3> : null}
        {props.sub ? <div className="sub-heading">{props.sub}</div> : null}
      </div>
      <div>{props.children}</div>
    </div>
  );
}

/** `SelectSetting` from Stash: a `Form.Control` rendered as a select. */
function Select(props: {
  value: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
}): unknown {
  return (
    <FormControl
      className="input-control"
      as="select"
      value={props.value}
      onChange={(event: Event) => {
        props.onChange((event.target as HTMLSelectElement).value);
      }}
    >
      {props.options.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </FormControl>
  );
}

/** `BooleanSetting` from Stash. */
function Switch(props: {
  id: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}): unknown {
  return (
    <FormSwitch
      id={props.id}
      checked={props.checked}
      onChange={() => props.onChange(!props.checked)}
    />
  );
}

/** The source value the select shows: the loaded source, else the stored one. */
function sourceValue(prefs: Record<string, unknown>): string {
  const latest = state.d.latest as LatestSource | null;
  if (latest?.source) {
    return latest.source.endpoint || latest.source.name || "";
  }
  if (prefs.source) {
    // Older versions stored the box name; resolve it to an endpoint here.
    const chosen = resolveSource(state.boxes as BoxLike[], null);
    return chosen?.endpoint || String(prefs.source || "");
  }
  return "";
}

/** Clears the datasets and asks for them again, after a setting changed. */
function reloadDatasets(): void {
  state.d = {};
  state.err = {};
  state.fetchedAt = 0;
  state.page = 1;
  pageActions().ensureViewData();
  pageActions().render();
}

/** The lookback input applies on blur, as the change event did. */
function LookbackInput(): unknown {
  const [value, setValue] = React.useState(() => String(dpRecentDays()));
  const apply = () => {
    let days = Number.parseInt(value, 10);
    if (Number.isNaN(days) || days < 0) days = DP_LOOKBACK_DEFAULT;
    if (days > 3650) days = 3650;
    setValue(String(days));
    dpSetPrefs({ recentDays: days });
    reloadDatasets();
  };
  return (
    <FormControl
      className="input-control"
      type="number"
      min={0}
      max={3650}
      step={1}
      value={value}
      onChange={(event: Event) => {
        setValue((event.target as HTMLInputElement).value);
      }}
      onBlur={apply}
    />
  );
}

interface WorkerStatus {
  running?: boolean;
  pid?: number | null;
  heartbeat_age_ms?: number | null;
  version_matches?: boolean;
}

/** "6 minutes" and friends, for the heartbeat line. */
function ageText(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return t("dp.sync.never");
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return t("dp.sync.justNow");
  if (minutes < 60) return t("dp.sync.minutesAgo", { n: minutes });
  return t("dp.sync.hoursAgo", { n: Math.round(minutes / 60) });
}

/** A number input that applies on blur, like the lookback field. */
function NumberInput(props: {
  value: string;
  onApply: (value: number) => void;
}): unknown {
  const [text, setText] = React.useState(props.value);
  React.useEffect(() => {
    setText(props.value);
  }, [props.value]);
  return (
    <FormControl
      className="input-control"
      type="number"
      min={0}
      value={text}
      onChange={(event: Event) => {
        setText((event.target as HTMLInputElement).value);
      }}
      onBlur={() => {
        const parsed = Number.parseInt(text, 10);
        props.onApply(Number.isFinite(parsed) && parsed >= 0 ? parsed : 0);
      }}
    />
  );
}

/**
 * The background side: what the worker is, what it should do, and what it
 * last did.
 *
 * The values are Stash plugin settings (server-side), not this page's
 * preferences, because the worker reads them without a browser and has to see
 * the same numbers the reader set.
 */
function SyncSection(): unknown {
  const [cfg, setCfg] = React.useState<Record<string, unknown> | null>(null);
  const [worker, setWorker] = React.useState<WorkerStatus | null>(null);
  const [lastSync, setLastSync] = React.useState<number>(0);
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
    runPluginOp<{ at?: number }>({
      mode: "store",
      op: "sync.status",
      payload: {},
    })
      .then((value) => {
        setLastSync(Number(value?.at ?? 0));
      })
      .catch(() => {
        setLastSync(0);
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

  const save = (key: string, next: unknown) => {
    writePluginSetting(key, next)
      .then(() => {
        setCfg((current) => ({ ...(current ?? {}), [key]: next }));
        setNote("");
      })
      .catch(() => {
        setNote(t("dp.sync.saveFailed"));
      });
  };

  /** Queue a Stash plugin task; the job queue shows it from then on. */
  const dispatch = (task: "Sync" | "Scan", scope?: string) => {
    setBusy(task);
    runPluginTask(task, scope ? { scope } : {})
      .then(() => {
        const text = t(
          task === "Sync" ? "dp.sync.taskSync" : "dp.sync.taskScan"
        );
        setNote(text);
        pageActions().toast(text);
      })
      .catch((error: unknown) => {
        const text = String((error as Error)?.message || error);
        setNote(text);
        pageActions().toast(text);
      })
      .finally(() => {
        setBusy("");
        load();
      });
  };

  const daemon = (action: "start" | "stop") => {
    setBusy(action);
    runPluginOp({
      mode: "store",
      op: "sync.daemon",
      payload: { action },
    })
      .catch(() => undefined)
      .finally(() => {
        setBusy("");
        load();
      });
  };

  return (
    <SettingSection heading={t("dp.sync.heading")}>
      <Setting heading={t("dp.sync.worker")} sub={t("dp.sync.workerHint")}>
        <span className="sdr-dp-setting-controls">
          <span className="sdr-dp-syncstate">
            {worker?.running
              ? t("dp.sync.running", { pid: worker.pid ?? "?" })
              : t("dp.sync.stopped")}
            {worker ? ` · ${ageText(worker.heartbeat_age_ms)}` : ""}
          </span>
          <Button
            className="minimal"
            disabled={busy !== ""}
            onClick={() => daemon(worker?.running ? "stop" : "start")}
          >
            {worker?.running ? t("dp.sync.stop") : t("dp.sync.start")}
          </Button>
        </span>
      </Setting>
      <Setting heading={t("dp.sync.lastSync")}>
        <span className="sdr-dp-syncstate">
          {ageText(lastSync ? Date.now() - lastSync : null)}
        </span>
      </Setting>
      <Setting heading={t("dp.sync.enabled")} sub={t("dp.sync.enabledHint")}>
        <Switch
          id="sdr-dp-sync-enabled"
          checked={flag("syncEnabled", false)}
          onChange={(on) => save("syncEnabled", on)}
        />
      </Setting>
      <Setting heading={t("dp.sync.recentRefresh")}>
        <NumberInput
          value={String(number("recentRefreshMinutes", 720))}
          onApply={(next) => save("recentRefreshMinutes", next)}
        />
      </Setting>
      <Setting
        heading={t("dp.sync.actions")}
        sub={busy ? t("dp.sync.working") : note}
      >
        <span className="sdr-dp-setting-controls">
          <Button
            className="minimal"
            disabled={busy !== ""}
            onClick={() => dispatch("Sync")}
          >
            {t("dp.sync.syncNow")}
          </Button>
          <Button
            className="minimal"
            disabled={busy !== ""}
            onClick={() => dispatch("Scan", "subscribed")}
          >
            {t("dp.sync.scanSubscribed")}
          </Button>
        </span>
      </Setting>
    </SettingSection>
  );
}

export function SettingsView(): unknown {
  const prefs = dpPrefs();
  const [warning, setWarning] = React.useState<string | null>(null);
  const [ignCnt, setIgnCnt] = React.useState(counts());
  React.useEffect(() => {
    let live = true;
    void reloadDecisions().then(() => {
      if (live) setIgnCnt(counts());
    });
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="sdr-dp-settings">
      {warning ? <Alert variant="danger">{warning}</Alert> : null}

      {/* The ignored manager leads: it is what this page most wants found. */}
      <SettingSection heading="">
        <Setting
          heading={t("dp.settings.ignoredCount", {
            scenes: ignCnt.ignored,
            wanted: ignCnt.wanted,
          })}
        >
          <Button
            variant="secondary"
            onClick={() => pageActions().switchView("ignored")}
          >
            {t("dp.settings.manageIgnored")}
          </Button>
        </Setting>
      </SettingSection>

      <SettingSection heading={t("dp.settings.general")}>
        <Setting heading={t("dp.settings.source")}>
          <Select
            value={sourceValue(prefs)}
            options={(state.boxes as BoxLike[]).map((box) => [
              box.endpoint,
              brandNameWith(box.endpoint, box.name),
            ])}
            onChange={(value) => {
              if (!dpSetPrefs({ source: value })) {
                setWarning(t("dp.settings.saveFailed"));
              }
              // The badge counts per source; recompute right after switching.
              reloadDatasets();
            }}
          />
        </Setting>
        <Setting
          heading={t("dp.settings.lookback")}
          sub={t("dp.settings.lookbackHint")}
        >
          <LookbackInput />
        </Setting>
      </SettingSection>

      <SyncSection />

      {/* Reset to defaults: clears prefs (order/modules/rows/source/perPage/
          sort/mode all return to default; the notify keys are theirs, so the
          reader's choice stays). */}
      <div className="sdr-dp-reset">
        <Button
          variant="secondary"
          onClick={() => {
            try {
              localStorage.removeItem(`${LS_PREFIX}prefs`);
            } catch {
              /* the reset below still applies */
            }
            storePrefsReset();
            state.sort = "date-desc";
            reloadDatasets();
          }}
        >
          {t("dp.settings.reset")}
        </Button>
      </div>
    </div>
  );
}
