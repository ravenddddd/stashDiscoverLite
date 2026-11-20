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
import {
  downloaderKeys,
  indexerKeys,
  type SettingKey,
  settingEnum,
  settingText,
} from "@/config/settings-registry";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { Setting, SettingSection } from "../fields/setting-section";
import { IndexerStatus } from "../sources/indexer-status";
import { DownloaderStatus } from "../sources/downloader-status";
import { ImportPathSetting } from "../import/import-path";
import { DownloadPoliciesSetting } from "../download-policies";
import { Select, TextSetting } from "./controls";
import { useSettingsForm } from "./form";

export function IntegrationSettingsSection(): unknown {
  const { settings, loaded, save, saveMany, note } = useSettingsForm();
  const text = (key: SettingKey): string => settingText(settings, key);
  /**
   * The two integration switches: unset means "on when it was configured", so
   * an install that predates the switch keeps working without a migration.
   */
  const enabled = (key: SettingKey, fallback: boolean): boolean =>
    settingFlag(settings[key], fallback);
  // The indexer's provider and its values. Each provider keeps its own pair,
  // so switching the type does not overwrite the other setup; the key names
  // come from the registry, so a typo cannot silence one provider.
  const indexerType = settingEnum(settings, "indexerType");
  const indexer = indexerKeys(indexerType);
  const indexerUrl = text(indexer.url);
  const indexerKey = text(indexer.key);
  const indexerOn = (): boolean => {
    const configured =
      Boolean(indexerUrl.trim()) &&
      (indexerType === "prowlarr" || Boolean(indexerKey.trim()));
    return enabled("indexerEnabled", configured);
  };
  // Same per-provider shape for the downloader: the selected type owns the
  // URL/account rows, so switching keeps the other setup.
  const downloaderType = settingEnum(settings, "downloaderType");
  const downloader = downloaderKeys(downloaderType);
  const downloaderUrl = text(downloader.url);
  const downloaderUsername = text(downloader.user);
  const downloaderPassword = text(downloader.pass);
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
              onApply={(next) => save(indexer.url, next)}
            />
          </Setting>
          <Setting heading={t("dp.settings.indexerKey")}>
            <TextSetting
              value={indexerKey}
              secret
              onApply={(next) => save(indexer.key, next)}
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
              onApply={(next) => save(downloader.url, next)}
            />
          </Setting>
          <Setting heading={t("dp.settings.downloaderUser")}>
            <TextSetting
              value={downloaderUsername}
              onApply={(next) => save(downloader.user, next)}
            />
          </Setting>
          <Setting heading={t("dp.settings.downloaderPass")}>
            <TextSetting
              value={downloaderPassword}
              secret
              onApply={(next) => save(downloader.pass, next)}
            />
          </Setting>
          {/* qB's mapping now lives in its default download policy; this row
              stays for Transmission, which has no policies yet. The pair is
              still proven by the marker test before it saves. */}
          {downloaderType === "qbittorrent" ? null : (
            <Setting
              heading={t("dp.settings.importMap")}
              sub={t("dp.settings.importMapHint")}
            >
              <ImportPathSetting
                provider={downloaderType}
                stashPath={text("transmissionImportTo")}
                mappedFrom={text("transmissionImportFrom")}
                onSave={save}
              />
            </Setting>
          )}
        </>
      ) : null}
      {/* qB only: the policy fields (category, autoTMM, the three flags) have no
          Transmission counterpart; what a policy carries for it is the path
          mapping and import actions, which its own cards cover today. */}
      {downloaderType === "qbittorrent" ? <DownloadPoliciesSetting /> : null}
      {note ? <Setting heading="">{note}</Setting> : null}
    </SettingSection>
  );
}
