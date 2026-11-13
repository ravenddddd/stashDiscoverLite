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
import { cacheOnlyForced } from "@/config/cache-preference";
import { defaultSceneState, nextSceneState } from "@/config/scene-state";
import { defaultPerformerFilter } from "@/config/performer-filter";
import { STATE_LOOK } from "@/ui/state-filter-button";
import {
  genderLabel,
  PerformerGenderButton,
  PerformerLibraryButton,
  PerformerTransButton,
} from "@/features/discover/ui/performer-filters";
import { t, tn } from "@/lib/i18n";
import { ageText } from "@/lib/age";
import { React } from "@/ui/react";
import {
  Button,
  faCalendarCheck,
  faHardDrive,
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
import { IndexerStatus } from "./indexer-status";
import { DownloaderStatus } from "./downloader-status";
import { ImportPathSetting } from "./import-path";
import { ImportIdentifySetting } from "./import-identify";
import {
  type AfterDecision,
  parseAfterDecision,
  setAfterDecision,
} from "@/config/modal-behavior";
import { runPluginTask } from "@/api/catalog";
import { readSubscriptionCounts, type SourceCounts } from "@/api/subscriptions";
import { getStashBoxes } from "@/config/boxes";
import { runPluginOp } from "@/api/plugin-op";
import { entityStates, type EntityStateRow } from "@/api/entities";
import type { EntityKind } from "@/features/entity/entity-state-api";
import { boxNameForEndpoint } from "@/lib/box-name";
import { entityStateListUrl } from "@/features/entity/native-list-link";
import {
  ImportFavoritesSection,
  type ImportFavoritesResult,
} from "@/features/entity/import-favorites";
import { pageActions } from "@/features/discover/context";
import type { BoxLike } from "@/features/discover/data/source";
import { notifyPage, pageState as state } from "@/features/discover/state";
import { Setting, SettingSection } from "./setting-section";
import { NumberInput } from "./number-input";
import { RequestStatsSection } from "./request-stats";
import { CacheSection } from "./cache-section";
import { ScraperChainSection } from "./scrapers";
import { DatabaseSection } from "./database";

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
  disabled?: boolean;
  onChange: (on: boolean) => void;
}): unknown {
  return (
    <FormSwitch
      id={props.id}
      checked={props.checked}
      disabled={props.disabled}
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
  // The after-decision select is optimistic: the write is a round trip, and
  // the control must not snap back to the old value while it lands.
  const [after, setAfter] = React.useState<AfterDecision | null>(null);
  const [note, setNote] = React.useState("");
  // The source list is drawn from Stash's configured boxes. Reaching this page
  // by address never loads the datasets that fill them, so it reads them here.
  const [boxesReady, setBoxesReady] = React.useState(
    () => (state.boxes as BoxLike[]).length > 0
  );

  React.useEffect(() => {
    readPluginSettings(true)
      .then((value) => {
        setCfg(value);
        setAfter(parseAfterDecision(value.modalAfter));
      })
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
  // The indexer's provider and its values. Each provider keeps its own pair,
  // so switching the type does not overwrite the other setup.
  const indexerType = text("indexerType") || "jackett";
  const indexerUrlKey =
    indexerType === "prowlarr" ? "prowlarrUrl" : "jackettUrl";
  const indexerKeyKey =
    indexerType === "prowlarr" ? "prowlarrApiKey" : "jackettApiKey";
  const indexerUrl = text(indexerUrlKey);
  const indexerKey = text(indexerKeyKey);
  const indexerOn = (): boolean => {
    const configured =
      Boolean(indexerUrl.trim()) &&
      (indexerType === "prowlarr" || Boolean(indexerKey.trim()));
    return enabled("indexerEnabled", configured);
  };
  // Same per-provider shape for the downloader: the selected type owns the
  // URL/account rows, so switching keeps the other setup.
  const downloaderType = text("downloaderType") || "qbittorrent";
  const downloaderUrlKey =
    downloaderType === "transmission" ? "transmissionUrl" : "qbittorrentUrl";
  const downloaderUserKey =
    downloaderType === "transmission"
      ? "transmissionUsername"
      : "qbittorrentUsername";
  const downloaderPassKey =
    downloaderType === "transmission"
      ? "transmissionPassword"
      : "qbittorrentPassword";
  const downloaderUrl = text(downloaderUrlKey);
  const downloaderUsername = text(downloaderUserKey);
  const downloaderPassword = text(downloaderPassKey);
  const downloaderOn = (): boolean =>
    enabled("downloaderEnabled", Boolean(downloaderUrl.trim()));
  // The unreleased default: the word before its toggle names the current
  // state, and the toggle's pressed look repeats the toolbar's filter — on
  // means released only, so the two buttons read the same way.
  const includeUpcoming = settingFlag(value.includeUpcoming);
  const releasedOnly = !includeUpcoming;
  const upcomingLabel = t(
    includeUpcoming ? "released.shown" : "released.hidden"
  );
  const sceneDefault = defaultSceneState(value);
  const perfFilter = defaultPerformerFilter(value);
  const cacheDefault = settingFlag(value.cachedOnly);
  // A wanted or ignored default makes every list read the decisions, so the
  // cache row states that instead of offering a switch with no effect.
  const cacheForced = cacheOnlyForced(sceneDefault);
  const cacheLabel = t(
    cacheForced
      ? "dp.cache.locked"
      : cacheDefault
        ? "dp.cache.on"
        : "dp.cache.off"
  );

  return (
    <>
      <SettingSection heading={t("dp.settings.plugin")}>
        {/* The sources are a list, not one row's control: the order and the
            switches together decide what every read uses. The add button opens
            Stash's own metadata-providers tab; the stash-box section carries
            `id="stash-boxes"`, which the browser's fragment scrolling honours. */}
        <div className="setting sdl-setting-block">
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

        <Setting heading={t("dp.settings.upcoming")}>
          {/* Only draw the switch once the stored value is in: a click on a
              placeholder renders the opposite of what the reader sees. */}
          {cfg ? (
            // The same icon toggle as the toolbar's released filter, at the
            // default layer: the word before it names the state, and the
            // button's pressed look repeats it.
            <span className="sdl-dp-setting-controls">
              <span className="sdl-dp-setting-state">{upcomingLabel}</span>
              <Button
                variant={releasedOnly ? "primary" : "secondary"}
                className="sdl-released-session"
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
          heading={t("dp.settings.cacheOnly")}
          sub={t("dp.settings.cacheOnlyHint")}
        >
          {cfg ? (
            <span className="sdl-dp-setting-controls">
              <span className="sdl-dp-setting-state">{cacheLabel}</span>
              <Button
                variant={cacheForced || cacheDefault ? "primary" : "secondary"}
                className="sdl-cache-toggle"
                aria-pressed={cacheForced || cacheDefault}
                aria-label={cacheLabel}
                disabled={cacheForced}
                onClick={() => {
                  save("cachedOnly", !cacheDefault);
                  reloadDatasets();
                }}
              >
                <Icon icon={faHardDrive} />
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
            <span className="sdl-dp-setting-controls">
              <span className="sdl-dp-setting-state">
                {t(`state.${sceneDefault}`)}
              </span>
              <Button
                variant={STATE_LOOK[sceneDefault].variant}
                className="sdl-state-toggle"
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
          heading={t("dp.settings.perfGender")}
          sub={t("dp.settings.perfGenderHint")}
        >
          {/* The performers page's gender bucket default. The toolbar's
              control cycles the same three values. */}
          {cfg ? (
            <span className="sdl-dp-setting-controls">
              <span className="sdl-dp-setting-state">
                {genderLabel(perfFilter.gender)}
              </span>
              <PerformerGenderButton
                gender={perfFilter.gender}
                onSelect={(gender) => {
                  save("perfGender", gender);
                  reloadDatasets();
                }}
              />
            </span>
          ) : null}
        </Setting>
        <Setting
          heading={t("dp.settings.perfTrans")}
          sub={t("dp.settings.perfTransHint")}
        >
          {cfg ? (
            <span className="sdl-dp-setting-controls">
              <span className="sdl-dp-setting-state">
                {t(
                  perfFilter.trans
                    ? "dp.perfFilter.trans.on"
                    : "dp.perfFilter.trans.off"
                )}
              </span>
              <PerformerTransButton
                trans={perfFilter.trans}
                onSelect={(trans) => {
                  save("perfTrans", trans);
                  reloadDatasets();
                }}
              />
            </span>
          ) : null}
        </Setting>
        <Setting
          heading={t("dp.settings.perfLib")}
          sub={t("dp.settings.perfLibHint")}
        >
          {cfg ? (
            <span className="sdl-dp-setting-controls">
              <span className="sdl-dp-setting-state">
                {t(
                  perfFilter.lib
                    ? "dp.perfFilter.lib.on"
                    : "dp.perfFilter.lib.off"
                )}
              </span>
              <PerformerLibraryButton
                lib={perfFilter.lib}
                onSelect={(lib) => {
                  save("perfLib", lib);
                  reloadDatasets();
                }}
              />
            </span>
          ) : null}
        </Setting>
      </SettingSection>

      {/* A reading preference, kept in the plugin settings (config/modal-
          behavior) so it follows the reader to any browser. */}
      <SettingSection heading={t("dp.settings.interface")}>
        <Setting
          heading={t("dp.settings.modal")}
          sub={t("dp.settings.modalHint")}
        >
          <Select
            value={after ?? parseAfterDecision(cfg?.modalAfter)}
            options={[
              ["close", t("dp.settings.modalClose")],
              ["stay", t("dp.settings.modalStay")],
              ["next", t("dp.settings.modalNext")],
            ]}
            onChange={(value) => {
              const next = value as AfterDecision;
              const previous = after ?? parseAfterDecision(cfg?.modalAfter);
              setAfter(next);
              setAfterDecision(next).catch(() => {
                setAfter(previous);
                console.warn("[SDL] modal preference not saved");
              });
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
          heading={t("dp.settings.indexer")}
          sub={t("dp.settings.indexerHint")}
        >
          {cfg ? (
            <span className="sdl-dp-setting-controls">
              <IndexerStatus
                type={indexerType}
                url={indexerUrl}
                apiKey={indexerKey}
                on={indexerOn()}
              />
              <Switch
                id="sdl-dp-indexer-enabled"
                checked={indexerOn()}
                onChange={(on) => save("indexerEnabled", on)}
              />
            </span>
          ) : null}
        </Setting>
        {cfg && indexerOn() ? (
          <>
            <Setting heading={t("dp.settings.indexerType")}>
              <Select
                value={indexerType}
                options={[
                  ["jackett", "Jackett"],
                  ["prowlarr", "Prowlarr"],
                ]}
                onChange={(next) => save("indexerType", next)}
              />
            </Setting>
            <Setting heading={t("dp.settings.indexerUrl")}>
              <TextSetting
                value={indexerUrl}
                onApply={(next) => save(indexerUrlKey, next)}
              />
            </Setting>
            <Setting heading={t("dp.settings.indexerKey")}>
              <TextSetting
                value={indexerKey}
                secret
                onApply={(next) => save(indexerKeyKey, next)}
              />
            </Setting>
          </>
        ) : null}
        <Setting
          heading={t("dp.settings.downloader")}
          sub={t("dp.settings.downloaderHint")}
        >
          {cfg ? (
            <span className="sdl-dp-setting-controls">
              <DownloaderStatus
                url={downloaderUrl}
                username={downloaderUsername}
                password={downloaderPassword}
                type={downloaderType}
                on={downloaderOn()}
              />
              <Switch
                id="sdl-dp-downloader-enabled"
                checked={downloaderOn()}
                onChange={(on) => save("downloaderEnabled", on)}
              />
            </span>
          ) : null}
        </Setting>
        {cfg && downloaderOn() ? (
          <>
            <Setting heading={t("dp.settings.downloaderType")}>
              {/* The provider picks the probe and the push API; each keeps its
                  own URL and account, so switching does not overwrite them. */}
              <Select
                value={downloaderType}
                options={[
                  ["qbittorrent", "qBittorrent"],
                  ["transmission", "Transmission"],
                ]}
                onChange={(next) => save("downloaderType", next)}
              />
            </Setting>
            <Setting heading={t("dp.settings.downloaderUrl")}>
              <TextSetting
                value={downloaderUrl}
                onApply={(next) => save(downloaderUrlKey, next)}
              />
            </Setting>
            <Setting heading={t("dp.settings.downloaderUser")}>
              <TextSetting
                value={downloaderUsername}
                onApply={(next) => save(downloaderUserKey, next)}
              />
            </Setting>
            <Setting heading={t("dp.settings.downloaderPass")}>
              <TextSetting
                value={downloaderPassword}
                secret
                onApply={(next) => save(downloaderPassKey, next)}
              />
            </Setting>
            <Setting
              heading={t("dp.settings.autoImport")}
              sub={t("dp.settings.autoImportHint")}
            >
              <Switch
                id="sdl-dp-auto-import"
                checked={settingFlag(value.autoImport)}
                onChange={(on) => save("autoImport", on)}
              />
            </Setting>
            {/* The downloader and Stash often mount the same folder under
                different paths; the test proves the pair before saving it. */}
            <Setting
              heading={t("dp.settings.importMap")}
              sub={t("dp.settings.importMapHint")}
            >
              <ImportPathSetting
                provider={downloaderType}
                stashPath={
                  downloaderType === "transmission"
                    ? text("transmissionImportTo")
                    : text("qbittorrentImportTo")
                }
                mappedFrom={
                  downloaderType === "transmission"
                    ? text("transmissionImportFrom")
                    : text("qbittorrentImportFrom")
                }
                onSave={save}
              />
            </Setting>
            <Setting
              heading={t("dp.settings.importMetadata")}
              sub={t("dp.settings.importMetadataHint")}
            >
              <Switch
                id="sdl-dp-import-metadata"
                checked={settingFlag(value.importMetadata, true)}
                onChange={(on) => save("importMetadata", on)}
              />
            </Setting>
            <Setting
              heading={t("dp.settings.importOptions")}
              sub={t("dp.settings.importOptionsHint")}
            >
              <ImportIdentifySetting />
            </Setting>
            <Setting
              heading={t("dp.settings.importCreateMissing")}
              sub={t("dp.settings.importCreateMissingHint")}
            >
              <Switch
                id="sdl-dp-import-create-missing"
                checked={settingFlag(value.importCreateMissing)}
                onChange={(on) => save("importCreateMissing", on)}
              />
            </Setting>
            <Setting
              heading={t("dp.settings.importGenerate")}
              sub={t("dp.settings.importGenerateHint")}
            >
              <Switch
                id="sdl-dp-import-generate"
                checked={settingFlag(value.importGenerate)}
                onChange={(on) => save("importGenerate", on)}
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

/**
 * The background side: what the worker is, what it should do, and what it
 * last did.
 *
 * The values are Stash plugin settings (server-side), not this page's
 * preferences, because the worker reads them without a browser and has to see
 * the same numbers the reader set.
 */
interface SyncStatus {
  at?: number;
  summary?: {
    groups?: number;
    pages?: number;
    rows?: number;
    truncated?: number;
  };
}

function SyncSection(): unknown {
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
    ((state.boxes as BoxLike[]) ?? [])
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
      <span className="sdl-source-count" title={props.label}>
        <Icon icon={props.icon} />
        <span>{props.value}</span>
      </span>
    );
  }
  return (
    <a
      className="sdl-source-count"
      href={entityStateListUrl(props.kind, "ignored", props.endpoint)}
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
  // Every configured source gets a row, zero or not: the section is a view of
  // the sources, and a source that only disappears when it has nothing to say
  // makes the reader wonder whether it was counted at all.
  for (const box of state.boxes as BoxLike[]) {
    bySource.set(box.endpoint, { performer: 0, studio: 0, tag: 0 });
  }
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
        <div className="sdl-source-list">
          {sources.map(([endpoint, counts]) => (
            <div className="sdl-source-row" key={endpoint}>
              <span className="sdl-source-who">
                <span className="sdl-source-name">
                  {boxNameForEndpoint(endpoint)}
                </span>
                <span className="sdl-source-endpoint">{endpoint}</span>
              </span>
              <span className="sdl-source-counts">
                <IgnoredCount
                  kind="performer"
                  endpoint={endpoint}
                  icon={faUser}
                  value={counts.performer}
                  label={tn("performer")}
                />
                <IgnoredCount
                  kind="studio"
                  endpoint={endpoint}
                  icon={faVideo}
                  value={counts.studio}
                  label={tn("studio")}
                />
                <IgnoredCount
                  kind="tag"
                  endpoint={endpoint}
                  icon={faTags}
                  value={counts.tag}
                  label={tn("tag")}
                />
              </span>
            </div>
          ))}
        </div>
      )}
    </SettingSection>
  );
}

export /**
 * "Import favourites": Stash's own heart, turned into this plugin's follow.
 *
 * The dialog does the work; this only says what came of it and refetches the
 * page behind it, because the subscriptions the reader just made are what the
 * dashboards read.
 */
function FavoritesSection(): unknown {
  return (
    <SettingSection heading={t("dp.favorites.heading")}>
      <ImportFavoritesSection
        onDone={(result: ImportFavoritesResult) => {
          pageActions().toast(
            result.skipped
              ? t("dp.favorites.doneSkipped", {
                  n: result.subscribed,
                  skipped: result.skipped,
                })
              : t("dp.favorites.done", { n: result.subscribed })
          );
          reloadDatasets();
        }}
      />
    </SettingSection>
  );
}

export function SettingsView(): unknown {
  return (
    <div className="sdl-dp-settings">
      <PluginSettingsSection />

      <FavoritesSection />

      <SyncSection />

      <IgnoredEntitiesSection />

      <RequestStatsSection />

      <CacheSection />

      <ScraperChainSection />

      <DatabaseSection />
    </div>
  );
}
