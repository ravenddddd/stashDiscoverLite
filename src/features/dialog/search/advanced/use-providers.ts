/**
 * Which indexer and downloader this panel is using.
 *
 * The choice belongs to the page session, not to the settings: switching here
 * changes what this dialog asks and where it pushes, and the settings keep the
 * default. The provider switches still decide whether there is a search
 * bar or a push button at all; they are optimistic until the settings answer,
 * so a configured setup does not flash an empty bar.
 */
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { settingText, settingValue } from "@/config/settings-registry";
import { INDEXER_IDS, INDEXER_SPECS, indexerSpec } from "@/config/indexers";
import {
  DOWNLOADER_IDS,
  DOWNLOADER_SPECS,
  downloaderSpec,
} from "@/config/downloaders";
import { currentIndexerProvider } from "@/config/indexer-identity";
import { providerStateOf } from "@/config/provider-state";
import { t } from "@/lib/i18n";
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";
import { DOWNLOADER_OFF, setDialogProvider, useDialogSearch } from "../state";
import { type ProviderChoices } from "./panel";

/** Display names for the provider kinds; the settings hold the slugs. */
export const INDEXER_NAMES: Record<string, string> = Object.fromEntries(
  INDEXER_SPECS.map((spec) => [spec.id, spec.name])
);
export const DOWNLOADER_NAMES: Record<string, string> = Object.fromEntries(
  DOWNLOADER_SPECS.map((spec) => [spec.id, spec.name])
);

export function useProviders(): {
  provider: string;
  downloader: string;
  enabled: { indexer: boolean; downloader: boolean };
  /** The settings' switch and this session's choice, together. */
  downloaderOn: boolean;
  providers: ProviderChoices;
} {
  const settings = usePluginSettings();
  // A provider switched in this session wins; the settings hold the default.
  const switchedProvider = useDialogSearch((state) => state.provider);
  const switchedDownloader = useDialogSearch((state) => state.downloader);
  const provider = currentIndexerProvider(settings, switchedProvider);

  // Until Stash answers, the switches read as on, so a configured setup does
  // not flash an empty bar. After that the snapshot is the truth: a settings
  // change reaches the panel without reopening the dialog.
  const settingsReady = pluginSettingsSnapshot() !== null;
  const enabled = settingsReady
    ? providerStateOf(settings)
    : { indexer: true, downloader: true };

  // The settings' switch and this session's choice together: the session may
  // take the downloader off, or name a configured one while the settings'
  // switch is off. The push it sends carries the same choice as an override.
  const downloaderOff =
    switchedDownloader === DOWNLOADER_OFF ||
    (switchedDownloader === null && !enabled.downloader);
  const downloader = downloaderOff
    ? ""
    : (switchedDownloader ??
      String(settingValue(settings, "downloaderType") ?? "")
        .trim()
        .toLowerCase());

  const configuredIndexer = (type: string): boolean => {
    const spec = indexerSpec(type);
    if (!spec) return false;
    const url = settingText(settings, spec.urlKey).trim();
    if (!url) return false;
    return (
      !spec.keyRequired || Boolean(settingText(settings, spec.keyKey).trim())
    );
  };
  const configuredDownloader = (type: string): boolean => {
    const spec = downloaderSpec(type);
    return !!spec && Boolean(settingText(settings, spec.urlKey).trim());
  };

  const downloaderOn = !downloaderOff;

  const providers: ProviderChoices = {
    indexer: {
      type: provider,
      name: INDEXER_NAMES[provider] ?? provider,
    },
    downloader: downloaderOff
      ? { type: DOWNLOADER_OFF, name: t("sdl.general.off") }
      : {
          type: downloader,
          name: DOWNLOADER_NAMES[downloader] ?? downloader,
        },
    // Only the providers this setup can actually use; the one in use stays
    // even when its configuration has gone, so the switch never loses its
    // current choice. Configuring a provider is a settings job, not this one.
    indexers: INDEXER_IDS.filter(
      (type) => type === provider || configuredIndexer(type)
    ).map((type) => ({
      type,
      name: INDEXER_NAMES[type] ?? type,
    })),
    // "Off" is one more choice, always last. The settings' switch only says
    // which choice starts selected; the configured ones stay pickable, and a
    // pick names the downloader for that push explicitly.
    downloaders: [
      ...DOWNLOADER_IDS.filter(
        (type) => type === downloader || configuredDownloader(type)
      ).map((type) => ({
        type,
        name: DOWNLOADER_NAMES[type] ?? type,
      })),
      { type: DOWNLOADER_OFF, name: t("sdl.general.off") },
    ],
    onSwitchIndexer: (type) => setDialogProvider("indexer", type),
    onSwitchDownloader: (type) => setDialogProvider("downloader", type),
  };

  return { provider, downloader, enabled, downloaderOn, providers };
}
