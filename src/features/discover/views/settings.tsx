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
  settingFlag,
  writePluginSetting,
} from "@/config/plugin-settings";
import { defaultSceneState, nextSceneState } from "@/config/scene-state";
import { STATE_LOOK } from "@/ui/state-filter-button";
import { t } from "@/lib/i18n";
import { ageText } from "@/lib/age";
import { React } from "@/ui/react";
import {
  Button,
  faCalendarCheck,
  faTags,
  faUser,
  faVideo,
  FormControl,
  FormattedMessage,
  FormSwitch,
  Icon,
  RouterLink,
} from "@/native/stash";
import { SourceOrderList } from "./source-order-list";
import { JackettStatus } from "./jackett-status";
import { QbStatus } from "./qb-status";
import {
  type AfterDecision,
  afterDecision,
  setAfterDecision,
} from "@/config/modal-behavior";
import { runPluginTask } from "@/api/catalog";
import { readSubscriptionCounts, type SourceCounts } from "@/api/subscriptions";
import { getStashBoxes } from "@/config/boxes";
import { runPluginOp } from "@/api/plugin-op";
import { entityStates, type EntityStateRow } from "@/api/entities";
import {
  STATE_FIELD,
  type EntityKind,
} from "@/features/entity/entity-state-api";
import { boxNameForEndpoint } from "@/lib/box-name";
import { stashListUrl } from "@/lib/stash-list";
import { pageActions } from "../context";
import type { BoxLike } from "../data/source";
import { notifyPage, pageState as state } from "../state";
import { Setting, SettingSection } from "../ui/setting-section";
import { RequestStatsSection } from "./request-stats";
import { ImageCacheSection } from "./image-cache-stats";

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

/** A plain text setting (Jackett URL, a password) with a save on blur. */
function TextSetting(props: {
  value: string;
  secret?: boolean;
  onApply: (value: string) => void;
}): unknown {
  const [text, setText] = React.useState(props.value);
  React.useEffect(() => {
    setText(props.value);
  }, [props.value]);
  return (
    <FormControl
      className="input-control"
      type={props.secret ? "password" : "text"}
      value={text}
      onChange={(event: Event) => {
        setText((event.target as HTMLInputElement).value);
      }}
      onBlur={() => props.onApply(text.trim())}
    />
  );
}

/**
 * The plugin's own settings, edited here instead of in Stash's plugin page.
 *
 * The values are the manifest's settings (server-side), because `Sync`, the
 * source requests and the image cache read them without a browser. This page
 * is only the editor.
 */
function PluginSettingsSection(): unknown {
  const [cfg, setCfg] = React.useState<Record<string, unknown> | null>(null);
  const [note, setNote] = React.useState("");
  // The source list is drawn from Stash's configured boxes. Reaching this page
  // by address never loads the datasets that fill them, so it reads them here.
  const [boxesReady, setBoxesReady] = React.useState(
    () => (state.boxes as BoxLike[]).length > 0
  );

  React.useEffect(() => {
    readPluginSettings(true)
      .then((value) => setCfg(value))
      .catch(() => setCfg({}));
  }, []);

  React.useEffect(() => {
    if (boxesReady) return;
    getStashBoxes()
      .then((boxes) => {
        state.boxes = boxes as BoxLike[];
        setBoxesReady(true);
        notifyPage();
      })
      .catch(() => setBoxesReady(true));
  }, [boxesReady]);

  // What is subscribed on each source, counted by the backend from Stash's
  // own custom field. A missing answer (no Python, an older backend) simply
  // leaves the counts off the rows.
  const [sourceCounts, setSourceCounts] = React.useState<Record<
    string,
    SourceCounts
  > | null>(null);
  React.useEffect(() => {
    let live = true;
    readSubscriptionCounts()
      .then((value) => {
        if (live) setSourceCounts(value);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const value = cfg ?? {};
  const text = (key: string): string => {
    const raw = value[key];
    return raw === undefined || raw === null ? "" : String(raw);
  };
  const number = (key: string, fallback: number): number => {
    const parsed = Number.parseInt(text(key), 10);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const save = (key: string, next: unknown): void => {
    writePluginSetting(key, next)
      .then(() => {
        setCfg((current) => ({ ...(current ?? {}), [key]: next }));
        setNote("");
      })
      .catch(() => setNote(t("dp.settings.saveFailed")));
  };
  /**
   * A switch's value, with "unset" meaning the caller's default.
   *
   * The two integration switches default to "on when it was configured": an
   * install that predates the switch keeps working without a migration, and a
   * fresh one starts with them off.
   */
  const enabled = (key: string, fallback: boolean): boolean =>
    settingFlag(value[key], fallback);
  // The unreleased default: the word before its toggle names the current
  // state, and the toggle's pressed look repeats the toolbar's filter — on
  // means released only, so the two buttons read the same way.
  const includeUpcoming = settingFlag(value.includeUpcoming);
  const releasedOnly = !includeUpcoming;
  const upcomingLabel = t(
    includeUpcoming ? "released.shown" : "released.hidden"
  );
  const sceneDefault = defaultSceneState(value);

  return (
    <>
      <SettingSection heading={t("dp.settings.plugin")}>
        {/* The sources are a list, not one row's control: the order and the
            switches together decide what every read uses. The add button opens
            Stash's own metadata-providers tab; the stash-box section carries
            `id="stash-boxes"`, which the browser's fragment scrolling honours. */}
        <div className="setting sdr-setting-block">
          <div>
            <h3>{t("dp.settings.source")}</h3>
            <div className="sub-heading">{t("dp.settings.sourceHint")}</div>
          </div>
          <div>
            {/* A router link drawn as a button (Stash's LinkContainer shape):
                the click stays in this tab and in the SPA. */}
            <RouterLink
              to="/settings?tab=metadata-providers#stash-boxes"
              className="btn btn-primary"
            >
              <FormattedMessage id="actions.add" />
            </RouterLink>
          </div>
        </div>
        {boxesReady ? (
          <SourceOrderList
            boxes={state.boxes as BoxLike[]}
            value={value.sources}
            counts={sourceCounts}
            onChange={(next) => {
              save("sources", JSON.stringify(next));
              reloadDatasets();
            }}
          />
        ) : null}

        <Setting
          heading={t("dp.settings.window")}
          sub={t("dp.settings.windowHint")}
        >
          <NumberInput
            value={String(number("recentDays", 30))}
            onApply={(next) => save("recentDays", String(next))}
          />
        </Setting>
        <Setting heading={t("dp.settings.upcoming")}>
          {/* Only draw the switch once the stored value is in: a click on a
              placeholder renders the opposite of what the reader sees. */}
          {cfg ? (
            // The same icon toggle as the toolbar's released filter, at the
            // default layer: the word before it names the state, and the
            // button's pressed look repeats it.
            <span className="sdr-dp-setting-controls">
              <span className="sdr-dp-setting-state">{upcomingLabel}</span>
              <Button
                variant={releasedOnly ? "primary" : "secondary"}
                className="sdr-released-session"
                aria-pressed={releasedOnly}
                aria-label={upcomingLabel}
                onClick={() => {
                  save("includeUpcoming", !includeUpcoming);
                  reloadDatasets();
                }}
              >
                <Icon icon={faCalendarCheck} />
              </Button>
            </span>
          ) : null}
        </Setting>
        <Setting
          heading={t("dp.settings.sceneFilter")}
          sub={t("dp.settings.sceneFilterHint")}
        >
          {/* The tri-state filter's default layer: the word before the button
              names it, the button's glyph and colour repeat it. */}
          {cfg ? (
            <span className="sdr-dp-setting-controls">
              <span className="sdr-dp-setting-state">
                {t(`state.${sceneDefault}`)}
              </span>
              <Button
                variant={STATE_LOOK[sceneDefault].variant}
                className="sdr-state-toggle"
                aria-label={t(`state.${sceneDefault}`)}
                onClick={() => {
                  save("sceneState", nextSceneState(sceneDefault));
                  reloadDatasets();
                }}
              >
                <Icon icon={STATE_LOOK[sceneDefault].icon} />
              </Button>
            </span>
          ) : null}
        </Setting>
        <Setting
          heading={t("dp.settings.imageCache")}
          sub={t("dp.settings.imageCacheHint")}
        >
          <NumberInput
            value={String(number("imageCacheMb", 512))}
            onApply={(next) => save("imageCacheMb", next)}
          />
        </Setting>
      </SettingSection>

      {/* A reading preference, stored in this browser (config/modal-behavior):
          it describes how the reader works through a list. */}
      <SettingSection heading={t("dp.settings.interface")}>
        <Setting
          heading={t("dp.settings.modal")}
          sub={t("dp.settings.modalHint")}
        >
          <Select
            value={afterDecision()}
            options={[
              ["close", t("dp.settings.modalClose")],
              ["stay", t("dp.settings.modalStay")],
              ["next", t("dp.settings.modalNext")],
            ]}
            onChange={(value) => {
              setAfterDecision(value as AfterDecision);
              notifyPage();
            }}
          />
        </Setting>
      </SettingSection>

      <SettingSection heading={t("dp.settings.integrations")}>
        {/* Two optional integrations: each is a switch, and its fields appear
            only when it is on. Unset reads as "on when it was configured", so
            an existing setup is not hidden behind a switch on upgrade. */}
        <Setting
          heading={t("dp.settings.jackett")}
          sub={t("dp.settings.jackettHint")}
        >
          {cfg ? (
            <span className="sdr-dp-setting-controls">
              <JackettStatus
                url={text("jackettUrl")}
                apiKey={text("jackettApiKey")}
                on={enabled(
                  "jackettEnabled",
                  Boolean(text("jackettUrl") && text("jackettApiKey"))
                )}
              />
              <Switch
                id="sdr-dp-jackett-enabled"
                checked={enabled(
                  "jackettEnabled",
                  Boolean(text("jackettUrl") && text("jackettApiKey"))
                )}
                onChange={(on) => save("jackettEnabled", on)}
              />
            </span>
          ) : null}
        </Setting>
        {cfg &&
        enabled(
          "jackettEnabled",
          Boolean(text("jackettUrl") && text("jackettApiKey"))
        ) ? (
          <>
            <Setting heading={t("dp.settings.jackettUrl")}>
              <TextSetting
                value={text("jackettUrl")}
                onApply={(next) => save("jackettUrl", next)}
              />
            </Setting>
            <Setting heading={t("dp.settings.jackettKey")}>
              <TextSetting
                value={text("jackettApiKey")}
                secret
                onApply={(next) => save("jackettApiKey", next)}
              />
            </Setting>
          </>
        ) : null}
        <Setting
          heading={t("dp.settings.downloader")}
          sub={t("dp.settings.downloaderHint")}
        >
          {cfg ? (
            <span className="sdr-dp-setting-controls">
              <QbStatus
                url={text("downloaderUrl")}
                username={text("downloaderUsername")}
                password={text("downloaderPassword")}
                type={text("downloaderType") || "qbittorrent"}
                on={enabled(
                  "downloaderEnabled",
                  Boolean(text("downloaderUrl"))
                )}
              />
              <Switch
                id="sdr-dp-downloader-enabled"
                checked={enabled(
                  "downloaderEnabled",
                  Boolean(text("downloaderUrl"))
                )}
                onChange={(on) => save("downloaderEnabled", on)}
              />
            </span>
          ) : null}
        </Setting>
        {cfg && enabled("downloaderEnabled", Boolean(text("downloaderUrl"))) ? (
          <>
            <Setting heading={t("dp.settings.downloaderType")}>
              {/* A select with one option on purpose: the backend accepts
                  qBittorrent only, and a free-text field invited typos that
                  read as "unsupported downloader" later. */}
              <Select
                value={text("downloaderType") || "qbittorrent"}
                options={[["qbittorrent", "qBittorrent"]]}
                onChange={(next) => save("downloaderType", next)}
              />
            </Setting>
            <Setting heading={t("dp.settings.downloaderUrl")}>
              <TextSetting
                value={text("downloaderUrl")}
                onApply={(next) => save("downloaderUrl", next)}
              />
            </Setting>
            <Setting heading={t("dp.settings.downloaderUser")}>
              <TextSetting
                value={text("downloaderUsername")}
                onApply={(next) => save("downloaderUsername", next)}
              />
            </Setting>
            <Setting heading={t("dp.settings.downloaderPass")}>
              <TextSetting
                value={text("downloaderPassword")}
                secret
                onApply={(next) => save("downloaderPassword", next)}
              />
            </Setting>
          </>
        ) : null}
        {note ? <Setting heading="">{note}</Setting> : null}
      </SettingSection>
    </>
  );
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

interface WorkerStatus {
  running?: boolean;
  pid?: number | null;
  heartbeat_age_ms?: number | null;
  version_matches?: boolean;
}

/** "6 minutes" and friends, for the heartbeat line. */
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
        pageActions().toast(text, { variant: "danger" });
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
      <Setting
        heading={t("dp.sync.autoStart")}
        sub={t("dp.sync.autoStartHint")}
      >
        <Switch
          id="sdr-dp-daemon-autostart"
          checked={flag("daemonAutoStart", true)}
          onChange={(on) => save("daemonAutoStart", on)}
        />
      </Setting>
      <Setting
        heading={t("dp.sync.pagesPerPass")}
        sub={t("dp.sync.pagesPerPassHint")}
      >
        <NumberInput
          value={String(number("syncPagesPerPass", 20))}
          onApply={(next) => save("syncPagesPerPass", next)}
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

const LIST_OF: Record<EntityKind, string> = {
  performer: "performers",
  studio: "studios",
  tag: "tags",
};

/**
 * The native list for one kind on one source, filtered to what that source's
 * row counted.
 *
 * Two criteria, ANDed: the state field (which lives on the library record) and
 * a link to this source (which is what the row counts). Without the second,
 * the link would open every ignored entity in the library — the same names on
 * whoever else linked them — instead of the row the reader clicked.
 */
function nativeIgnoredUrl(kind: EntityKind, endpoint: string): string {
  return stashListUrl(LIST_OF[kind], [
    {
      type: "custom_fields",
      value: [{ field: STATE_FIELD, value: ["ignored"], modifier: "EQUALS" }],
    },
    {
      type: "stash_id_endpoint",
      value: { endpoint, stashID: "" },
      modifier: "NOT_NULL",
    },
  ]);
}

/** One kind's ignored count; a link into Stash's list when it is not zero. */
function IgnoredCount(props: {
  kind: EntityKind;
  endpoint: string;
  icon: unknown;
  value: number;
  label: string;
}): unknown {
  if (!props.value) {
    return (
      <span className="sdr-source-count" title={props.label}>
        <Icon icon={props.icon} />
        <span>{props.value}</span>
      </span>
    );
  }
  return (
    <a
      className="sdr-source-count"
      href={nativeIgnoredUrl(props.kind, props.endpoint)}
      title={props.label}
      aria-label={props.label}
    >
      <Icon icon={props.icon} />
      <span>{props.value}</span>
    </a>
  );
}

/**
 * What is ignored, per source, and the way to see it in Stash's own lists.
 *
 * The state lives on the library record, so this is a count of source links,
 * not of entities: one performer linked on two sources counts once on each,
 * and each count links to that source's ignored entities only. The list is
 * Stash's own, so the field can be cleared from the entity's edit panel there.
 */
function IgnoredEntitiesSection(): unknown {
  const [rows, setRows] = React.useState<EntityStateRow[] | null>(null);

  React.useEffect(() => {
    let live = true;
    entityStates()
      .then((found) => {
        if (live) setRows(found);
      })
      .catch(() => {
        if (live) setRows([]);
      });
    return () => {
      live = false;
    };
  }, []);

  const bySource = new Map<string, Record<EntityKind, number>>();
  for (const row of rows ?? []) {
    if (row.state !== "ignored") continue;
    const counts = bySource.get(row.endpoint) ?? {
      performer: 0,
      studio: 0,
      tag: 0,
    };
    counts[row.kind] += 1;
    bySource.set(row.endpoint, counts);
  }
  const sources = [...bySource.entries()].sort(([left], [right]) =>
    left.localeCompare(right)
  );

  return (
    <SettingSection heading={t("dp.settings.ignored.heading")}>
      {rows === null ? null : sources.length === 0 ? (
        <p className="text-muted">{t("dp.settings.ignored.empty")}</p>
      ) : (
        <div className="sdr-source-list">
          {sources.map(([endpoint, counts]) => (
            <div className="sdr-source-row" key={endpoint}>
              <span className="sdr-source-who">
                <span className="sdr-source-name">
                  {boxNameForEndpoint(endpoint)}
                </span>
                <span className="sdr-source-endpoint">{endpoint}</span>
              </span>
              <span className="sdr-source-counts">
                <IgnoredCount
                  kind="performer"
                  endpoint={endpoint}
                  icon={faUser}
                  value={counts.performer}
                  label={t("dp.kind.performer")}
                />
                <IgnoredCount
                  kind="studio"
                  endpoint={endpoint}
                  icon={faVideo}
                  value={counts.studio}
                  label={t("dp.kind.studio")}
                />
                <IgnoredCount
                  kind="tag"
                  endpoint={endpoint}
                  icon={faTags}
                  value={counts.tag}
                  label={t("dp.kind.tag")}
                />
              </span>
            </div>
          ))}
        </div>
      )}
    </SettingSection>
  );
}

export function SettingsView(): unknown {
  return (
    <div className="sdr-dp-settings">
      <PluginSettingsSection />

      <SyncSection />

      <IgnoredEntitiesSection />

      <RequestStatsSection />

      <ImageCacheSection />
    </div>
  );
}
