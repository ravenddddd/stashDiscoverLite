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
  writePluginSettings,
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
} from "@/ui/performer-filters";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import {
  Button,
  faCalendarCheck,
  faHardDrive,
  FormattedMessage,
  Icon,
  RouterLink,
} from "@/native/stash";
import { SourceOrderList } from "../sources/source-order-list";
import {
  ImportFavoritesSection,
  type ImportFavoritesResult,
} from "@/features/entity/import-favorites";
import { IndexerStatus } from "../sources/indexer-status";
import { DownloaderStatus } from "../sources/downloader-status";
import { ImportPathSetting } from "../import/import-path";
import { ImportIdentifySetting } from "../import/import-identify";
import { IgnoredEntities } from "./ignored";
import {
  type AfterDecision,
  parseAfterDecision,
  setAfterDecision,
} from "@/config/modal-behavior";
import { readSubscriptionCounts, type SourceCounts } from "@/api/subscriptions";
import { getStashBoxes } from "@/config/boxes";
import { discoverBridge } from "@/stores/discover-bridge";
import type { BoxLike } from "@/config/boxes";
import { Setting, SettingSection } from "../fields/setting-section";
import { Select, Switch, TextSetting } from "./controls";
import { reloadDatasets } from "./shared";

/** `SelectSetting` from Stash: a `Form.Control` rendered as a select. */
export function PluginSettingsSection(): unknown {
  const [cfg, setCfg] = React.useState<Record<string, unknown> | null>(null);
  // The after-decision select is optimistic: the write is a round trip, and
  // the control must not snap back to the old value while it lands.
  const [after, setAfter] = React.useState<AfterDecision | null>(null);
  const [note, setNote] = React.useState("");
  // The source list is drawn from Stash's configured boxes. Reaching this page
  // by address never loads the datasets that fill them, so it reads them here.
  const [boxesReady, setBoxesReady] = React.useState(
    () => ((discoverBridge().boxes?.() ?? []) as BoxLike[]).length > 0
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
        discoverBridge().setBoxes?.(boxes as BoxLike[]);
        setBoxesReady(true);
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
  const saveMany = (patch: Record<string, unknown>): void => {
    writePluginSettings(patch)
      .then(() => {
        setCfg((current) => ({ ...(current ?? {}), ...patch }));
        setNote("");
      })
      .catch(() => setNote(t("dp.settings.saveFailed")));
  };
  const save = (key: string, next: unknown): void => {
    saveMany({ [key]: next });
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
  // switch is on and disabled. The label names what the list reads either way;
  // the disabled state is what says it was not the reader's pick.
  const cacheForced = cacheOnlyForced(sceneDefault);
  const cacheOn = cacheForced || cacheDefault;
  const cacheLabel = t(cacheOn ? "dp.cache.on" : "dp.cache.off");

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
            boxes={(discoverBridge().boxes?.() ?? []) as BoxLike[]}
            value={value.sources}
            counts={sourceCounts}
            onChange={(next) => {
              save("sources", JSON.stringify(next));
              reloadDatasets();
            }}
          />
        ) : null}

        {/* The favourites importer writes subscriptions, so it is a row under
            the source list it feeds, not a section of its own. */}
        <ImportFavoritesSection
          onDone={(result: ImportFavoritesResult) => {
            discoverBridge().toast?.(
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

        <Setting heading={t("dp.settings.sceneDefaults")}>
          {/* One row of scene defaults: the unreleased toggle, the read source
              and the scene filter's default state. */}
          {cfg ? (
            <span className="sdl-dp-setting-controls sdl-dp-setting-grid">
              <span className="sdl-dp-setting-pair">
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
              <span className="sdl-dp-setting-sep" aria-hidden="true" />
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state">{cacheLabel}</span>
                <Button
                  variant={cacheOn ? "primary" : "secondary"}
                  className="sdl-cache-toggle"
                  aria-pressed={cacheOn}
                  aria-label={t("dp.settings.readingAria", {
                    state: cacheLabel,
                  })}
                  disabled={cacheForced}
                  onClick={() => {
                    save("cachedOnly", !cacheDefault);
                    reloadDatasets();
                  }}
                >
                  <Icon icon={faHardDrive} />
                </Button>
              </span>
              <span className="sdl-dp-setting-sep" aria-hidden="true" />
              <span className="sdl-dp-setting-pair">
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
            </span>
          ) : null}
        </Setting>
        <Setting heading={t("dp.settings.performerDefaults")}>
          {/* The performers page's two filters, one row: the gender bucket
              and the other-genders switch, then the library switch. */}
          {cfg ? (
            <span className="sdl-dp-setting-controls sdl-dp-setting-grid">
              <span className="sdl-dp-setting-pair">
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
              <span className="sdl-dp-setting-sep" aria-hidden="true" />
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state">
                  {t(
                    perfFilter.trans
                      ? "dp.settings.trans.on"
                      : "dp.settings.trans.off"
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
              <span className="sdl-dp-setting-sep" aria-hidden="true" />
              <span className="sdl-dp-setting-pair">
                <span className="sdl-dp-setting-state">
                  {t(
                    perfFilter.lib
                      ? "dp.settings.lib.on"
                      : "dp.settings.lib.off"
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
            </span>
          ) : null}
        </Setting>
        {/* Last block of the card: what is ignored, counted per source. It is
            a view of the sources above, so it lives with them. */}
        <IgnoredEntities />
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
              discoverBridge().reload?.();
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
              {/* One control for the whole integration: which provider, or
                  off. The stored provider survives an "off", so turning it
                  back on restores the pair it was using — hence the switch's
                  key and the type's are written together. */}
              <Select
                value={indexerOn() ? indexerType : "off"}
                options={[
                  ["off", t("dp.settings.integrationOff")],
                  ["jackett", "Jackett"],
                  ["prowlarr", "Prowlarr"],
                ]}
                onChange={(next) => {
                  if (next === "off") {
                    save("indexerEnabled", false);
                    return;
                  }
                  saveMany({ indexerType: next, indexerEnabled: true });
                }}
              />
            </span>
          ) : null}
        </Setting>
        {cfg && indexerOn() ? (
          <>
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
              {/* Same shape as the indexer's: the provider is the switch, and
                  Off keeps the stored pair for the next time it is on. */}
              <Select
                value={downloaderOn() ? downloaderType : "off"}
                options={[
                  ["off", t("dp.settings.integrationOff")],
                  ["qbittorrent", "qBittorrent"],
                  ["transmission", "Transmission"],
                ]}
                onChange={(next) => {
                  if (next === "off") {
                    save("downloaderEnabled", false);
                    return;
                  }
                  saveMany({ downloaderType: next, downloaderEnabled: true });
                }}
              />
            </span>
          ) : null}
        </Setting>
        {cfg && downloaderOn() ? (
          <>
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
          </>
        ) : null}
        {note ? <Setting heading="">{note}</Setting> : null}
      </SettingSection>
      <SettingSection
        heading={t("dp.settings.scanSection")}
        sub={t("dp.settings.scanSectionHint")}
      >
        {/* What a finished download does, and what the source is allowed to
            write: the scan itself, then the metadata half. */}
        <Setting
          heading={t("dp.settings.autoScan")}
          sub={t("dp.settings.autoScanHint")}
        >
          <Switch
            id="sdl-dp-auto-scan"
            checked={settingFlag(value.autoScan)}
            onChange={(on) => save("autoScan", on)}
          />
        </Setting>
        <Setting
          heading={t("dp.settings.importMetadata")}
          sub={t("dp.settings.importMetadataHint")}
        >
          <Switch
            id="sdl-dp-import-metadata"
            checked={settingFlag(value.importMetadata)}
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
          heading={t("dp.settings.importGenerate")}
          sub={t("dp.settings.importGenerateHint")}
        >
          <Switch
            id="sdl-dp-import-generate"
            checked={settingFlag(value.importGenerate)}
            onChange={(on) => save("importGenerate", on)}
          />
        </Setting>
      </SettingSection>
    </>
  );
}
