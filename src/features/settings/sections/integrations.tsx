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
import { INDEXER_SPECS, indexerKeys, indexerSpec } from "@/config/indexers";
import {
  DOWNLOADER_SPECS,
  downloaderKeys,
  downloaderSpec,
} from "@/config/downloaders";
import { settingFlag } from "@/config/plugin-settings";
import {
  type SettingKey,
  settingEnum,
  settingText,
  settingValue,
} from "@/config/settings-registry";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { Setting, SettingSection } from "../fields/setting-section";
import { IndexerStatus } from "../sources/indexer-status";
import { DownloaderStatus } from "../sources/downloader-status";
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
    const spec = indexerSpec(indexerType);
    const configured =
      Boolean(indexerUrl.trim()) &&
      (!spec?.keyRequired || Boolean(indexerKey.trim()));
    return enabled("indexerEnabled", configured);
  };
  // Same per-provider shape for the downloader: the selected type owns the
  // URL/account rows, so switching keeps the other setup.
  const downloaderKind = String(settingValue(settings, "downloaderType") ?? "")
    .trim()
    .toLowerCase();
  const downloader = downloaderKeys(downloaderKind);
  const downloaderSpecFound = downloaderSpec(downloaderKind);
  const downloaderUrl = downloader ? text(downloader.url) : "";
  const downloaderUsername = downloader ? text(downloader.user) : "";
  const downloaderPassword = downloader ? text(downloader.pass) : "";
  const downloaderOn = (): boolean =>
    !!downloaderSpecFound &&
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
                ...INDEXER_SPECS.map(
                  (spec) => [spec.id, spec.name] as [string, string]
                ),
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
              type={downloaderKind}
              on={downloaderOn()}
            />
            {/* Same shape as the indexer's: the provider is the switch, and
                off keeps the stored pair for the next time it is on. */}
            <Select
              value={downloaderOn() ? downloaderKind : "off"}
              options={[
                ["off", t("dp.settings.integrationOff")],
                ...DOWNLOADER_SPECS.map(
                  (spec) => [spec.id, spec.name] as [string, string]
                ),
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
              onApply={(next) => downloader && save(downloader.url, next)}
            />
          </Setting>
          <Setting heading={t("dp.settings.downloaderUser")}>
            <TextSetting
              value={downloaderUsername}
              onApply={(next) => downloader && save(downloader.user, next)}
            />
          </Setting>
          <Setting heading={t("dp.settings.downloaderPass")}>
            <TextSetting
              value={downloaderPassword}
              secret
              onApply={(next) => downloader && save(downloader.pass, next)}
            />
          </Setting>
        </>
      ) : null}
      {/* Both policy rows (the chooser switch and "Download policies…") are
          part of the downloader's own configuration; with it switched off
          there is nothing to choose, so they hide with its other fields. */}
      {loaded && downloaderOn() ? <DownloadPoliciesSetting /> : null}
      {note ? <Setting heading="">{note}</Setting> : null}
    </SettingSection>
  );
}
