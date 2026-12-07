/**
 * Which indexer and downloader this panel is using, and what a switch would do.
 *
 * The integrations have switches in the plugin settings. An off indexer has no
 * search bar, an off downloader has no push button; the switches are optimistic
 * until the settings answer, so a configured setup does not flash an empty bar.
 */
import {
  readPluginSettings,
  writePluginSettings,
} from "@/config/plugin-settings";
import {
  settingEnum,
  settingText,
  settingValue,
} from "@/config/settings-registry";
import { INDEXER_IDS, INDEXER_SPECS, indexerSpec } from "@/config/indexers";
import {
  DOWNLOADER_IDS,
  DOWNLOADER_SPECS,
  downloaderSpec,
} from "@/config/downloaders";
import { integrationsOf } from "@/config/integrations";
import { t } from "@/lib/i18n";
import { toast } from "@/ui/toast";
import { React } from "@/ui/react";
import { usePluginSettings } from "@/ui/use-plugin-settings";
import { type ProviderUsage } from "./panel";

/** Display names for the provider kinds; the settings hold the slugs. */
export const INDEXER_NAMES: Record<string, string> = Object.fromEntries(
  INDEXER_SPECS.map((spec) => [spec.id, spec.name])
);
export const DOWNLOADER_NAMES: Record<string, string> = Object.fromEntries(
  DOWNLOADER_SPECS.map((spec) => [spec.id, spec.name])
);

export function useProviderUsage(): {
  provider: string;
  integrations: { indexer: boolean; downloader: boolean };
  usage: ProviderUsage;
} {
  const settings = usePluginSettings();
  const provider = settingEnum(settings, "indexerType");

  // Read once per panel (the settings module caches).
  const [integrations, setIntegrations] = React.useState({
    indexer: true,
    downloader: true,
  });
  React.useEffect(() => {
    let live = true;
    readPluginSettings()
      .then((cfg) => {
        if (live) setIntegrations(integrationsOf(cfg));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // Which provider a switch would use, before the settings say it does. The
  // downloader switch changes where pushes go, not the search itself.
  const downloader = String(settingValue(settings, "downloaderType") ?? "")
    .trim()
    .toLowerCase();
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

  // The write is the switch: nothing moves until the settings answer, so a
  // failed write leaves the panel on the provider it was using.
  const switchProvider = async (
    kind: "indexer" | "downloader",
    type: string
  ): Promise<void> => {
    const names = kind === "indexer" ? INDEXER_NAMES : DOWNLOADER_NAMES;
    const name = names[type] ?? type;
    const configured =
      kind === "indexer" ? configuredIndexer(type) : configuredDownloader(type);
    if (!configured) {
      toast(t("sdl.dialog.search.advanced.notConfigured", { provider: name }), {
        variant: "danger",
      });
      return;
    }
    try {
      await writePluginSettings(
        kind === "indexer"
          ? { indexerType: type, indexerEnabled: true }
          : { downloaderType: type, downloaderEnabled: true }
      );
      toast(t("sdl.dialog.search.advanced.switched", { provider: name }));
    } catch {
      toast(t("sdl.dialog.search.advanced.switchFailed"), {
        variant: "danger",
      });
    }
  };

  const usage: ProviderUsage = {
    indexer: {
      type: provider,
      name: INDEXER_NAMES[provider] ?? provider,
      status: !integrations.indexer
        ? "off"
        : configuredIndexer(provider)
          ? "on"
          : "missing",
    },
    downloader: {
      type: downloader,
      name: DOWNLOADER_NAMES[downloader] ?? downloader,
      status: !integrations.downloader
        ? "off"
        : configuredDownloader(downloader)
          ? "on"
          : "missing",
    },
    indexers: INDEXER_IDS.map((type) => ({
      type,
      name: INDEXER_NAMES[type] ?? type,
      status: configuredIndexer(type) ? "on" : "missing",
    })),
    downloaders: DOWNLOADER_IDS.map((type) => ({
      type,
      name: DOWNLOADER_NAMES[type] ?? type,
      status: configuredDownloader(type) ? "on" : "missing",
    })),
    onSwitchIndexer: (type) => void switchProvider("indexer", type),
    onSwitchDownloader: (type) => void switchProvider("downloader", type),
  };

  return { provider, integrations, usage };
}
