// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The two optional integrations: an indexer to search for download sources,
 * and a downloader to push them to.
 *
 * Each is one row whose control is a select — the provider, or off — and the
 * fields below it follow that choice. Unset reads as "on when it was
 * configured", so an install that predates the select keeps working without a
 * migration, and a fresh one starts off.
 */
import { settingFlag } from "@/config/plugin-settings";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { Setting, SettingSection } from "../fields/setting-section";
import { IndexerStatus } from "../sources/indexer-status";
import { DownloaderStatus } from "../sources/downloader-status";
import { ImportPathSetting } from "../import/import-path";
import { Select, TextSetting } from "./controls";
import { useSettingsForm } from "./form";

export function IntegrationSettingsSection(): unknown {
  const { settings, loaded, save, saveMany, note } = useSettingsForm();
  const text = (key: string): string => {
    const raw = settings[key];
    return raw === undefined || raw === null ? "" : String(raw);
  };
  /**
   * A switch's value, with "unset" meaning the caller's default: an install
   * that predates the switch keeps working without a migration.
   */
  const enabled = (key: string, fallback: boolean): boolean =>
    settingFlag(settings[key], fallback);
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

  return (
    <SettingSection heading={t("dp.settings.integrations")}>
      <Setting
        heading={t("dp.settings.indexer")}
        sub={t("dp.settings.indexerHint")}
      >
        {loaded ? (
          <span className="sdl-dp-setting-controls">
            <IndexerStatus
              type={indexerType}
              url={indexerUrl}
              apiKey={indexerKey}
              on={indexerOn()}
            />
            {/* One control for the whole integration: which provider, or off.
                The stored provider survives an "off", so turning it back on
                restores the pair it was using — hence the switch's key and the
                type's are written together. */}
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
      {loaded && indexerOn() ? (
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
        {loaded ? (
          <span className="sdl-dp-setting-controls">
            <DownloaderStatus
              url={downloaderUrl}
              username={downloaderUsername}
              password={downloaderPassword}
              type={downloaderType}
              on={downloaderOn()}
            />
            {/* Same shape as the indexer's: the provider is the switch, and
                off keeps the stored pair for the next time it is on. */}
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
      {loaded && downloaderOn() ? (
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
  );
}
