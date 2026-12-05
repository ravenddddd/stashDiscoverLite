// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The two optional integrations: an indexer to search for download sources,
 * and a downloader to push them to.
 *
 * Each is one row whose control is a select — the provider, or off — and the
 * fields below it follow that choice. Unset reads as "on when it was
 * configured", and off otherwise.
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
import { Button } from "@/native/stash";
import { React } from "@/ui/react";
import { Setting, SettingSection } from "../fields/setting-section";
import { IndexerStatus } from "../sources/indexer-status";
import { DownloaderStatus } from "../sources/downloader-status";
import type { ConnectionResult } from "../sources/connection-status";
import { DownloadPoliciesSetting } from "../integrations/download-policies";
import { DownloaderDialog } from "../integrations/downloader-dialog";
import { IndexerDialog } from "../integrations/indexer-dialog";
import { Select } from "./controls";
import { useSettingsForm } from "./form";
import { WhisparrSettings } from "./whisparr";

export function IntegrationSettingsSection(): unknown {
  const { settings, loaded, save, saveMany, note } = useSettingsForm();
  const text = (key: SettingKey): string => settingText(settings, key);
  /** The two integration switches: unset means "on when it was configured". */
  const enabled = (key: SettingKey, fallback: boolean): boolean =>
    settingFlag(settings[key], fallback);
  // The indexer's provider and its values. Each provider keeps its own pair,
  // so switching the type does not overwrite the other setup; the key names
  // come from the registry, so a typo cannot silence one provider.
  const indexerType = settingEnum(settings, "indexerType");
  const indexer = indexerKeys(indexerType);
  const indexerUrl = text(indexer.url);
  const indexerKey = text(indexer.key);
  const [indexerOpen, setIndexerOpen] = React.useState(false);
  const [indexerResults, setIndexerResults] = React.useState<
    Record<string, ConnectionResult>
  >({});
  const [downloaderResults, setDownloaderResults] = React.useState<
    Record<string, ConnectionResult>
  >({});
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
  const downloaderAuthMode =
    downloaderKind === "qbittorrent"
      ? text("qbittorrentAuthMode") || "credential"
      : "credential";
  const downloaderToken =
    downloaderKind === "qbittorrent" ? text("qbittorrentToken") : "";
  const downloaderOn = (): boolean =>
    !!downloaderSpecFound &&
    enabled("downloaderEnabled", Boolean(downloaderUrl.trim()));
  const [downloaderOpen, setDownloaderOpen] = React.useState(false);

  return (
    <SettingSection heading={t("sdl.settings.section.integrations")}>
      <Setting
        heading={t("sdl.settings.integrations.indexer")}
        sub={t("sdl.settings.integrations.indexer.hint")}
      >
        {loaded ? (
          <span className="sdl-dp-setting-controls">
            <IndexerStatus
              type={indexerType}
              url={indexerUrl}
              apiKey={indexerKey}
              on={indexerOn()}
              manual={false}
              onResult={(result) =>
                setIndexerResults((map) => ({
                  ...map,
                  [indexerType]: result,
                }))
              }
            />
            <Button
              variant="secondary"
              disabled={!indexerSpec(indexerType)}
              onClick={() => setIndexerOpen(true)}
            >
              {t("sdl.settings.general.settings")}
            </Button>
            {/* One control for the whole integration: which provider, or off.
                The stored provider survives an "off", so turning it back on
                restores the pair it was using — hence the switch's key and the
                type's are written together. */}
            <Select
              value={indexerOn() ? indexerType : "off"}
              options={[
                ["off", t("sdl.settings.integrations.general.providerOff")],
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
      {indexerOpen && loaded ? (
        <IndexerDialog
          settings={settings}
          kind={indexerType}
          known={indexerResults[indexerType]}
          onClose={() => setIndexerOpen(false)}
          onSave={(patch) => {
            saveMany(patch);
            setIndexerOpen(false);
          }}
        />
      ) : null}
      <Setting
        heading={t("sdl.settings.integrations.downloader")}
        sub={t("sdl.settings.integrations.downloader.hint")}
      >
        {loaded ? (
          <span className="sdl-dp-setting-controls">
            <DownloaderStatus
              url={downloaderUrl}
              username={downloaderUsername}
              password={downloaderPassword}
              onResult={(result) =>
                setDownloaderResults((map) => ({
                  ...map,
                  [downloaderKind]: result,
                }))
              }
              authMode={
                downloaderKind === "qbittorrent"
                  ? downloaderAuthMode
                  : undefined
              }
              token={
                downloaderKind === "qbittorrent" ? downloaderToken : undefined
              }
              type={downloaderKind}
              on={downloaderOn()}
              manual={false}
            />
            <Button
              variant="secondary"
              disabled={!downloaderSpecFound}
              onClick={() => setDownloaderOpen(true)}
            >
              {t("sdl.settings.general.settings")}
            </Button>
            {/* Same shape as the indexer's: the provider is the switch, and
                off keeps the stored pair for the next time it is on. */}
            <Select
              value={downloaderOn() ? downloaderKind : "off"}
              options={[
                ["off", t("sdl.settings.integrations.general.providerOff")],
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
      {downloaderOpen && loaded && downloaderSpecFound ? (
        <DownloaderDialog
          settings={settings}
          kind={downloaderKind}
          known={downloaderResults[downloaderKind]}
          onClose={() => setDownloaderOpen(false)}
          onSave={(patch) => {
            saveMany(patch);
            setDownloaderOpen(false);
          }}
        />
      ) : null}
      {/* Both policy rows (the chooser switch and "Download policies…") are
          part of the downloader's own configuration; with it switched off
          there is nothing to choose, so they hide with its other fields. */}
      {loaded && downloaderOn() ? <DownloadPoliciesSetting /> : null}
      <WhisparrSettings />
      {note ? <Setting heading="">{note}</Setting> : null}
    </SettingSection>
  );
}
