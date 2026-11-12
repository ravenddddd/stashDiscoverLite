/**
 * The plugin's optional integrations, as one answer.
 *
 * The two switches default to "on when it was configured": an install that
 * predates a switch keeps working without a migration, and a fresh one starts
 * with them off. Both the search panel (does it draw a bar?) and the modal's
 * action row (does it draw the search button?) ask here, so the two surfaces
 * cannot disagree about what "on" means.
 *
 * The indexer is whichever provider the settings name; its URL and key are the
 * generic keys, falling back to the pre-Prowlarr Jackett pair.
 */
import { settingFlag } from "@/config/plugin-settings";

export interface Integrations {
  indexer: boolean;
  downloader: boolean;
}

export function integrationsOf(
  settings: Record<string, unknown> | null | undefined
): Integrations {
  const text = (key: string): string => String(settings?.[key] ?? "").trim();
  const kind = text("indexerType").toLowerCase() || "jackett";
  const url = text(kind === "prowlarr" ? "prowlarrUrl" : "jackettUrl");
  const key = text(kind === "prowlarr" ? "prowlarrApiKey" : "jackettApiKey");
  // Jackett always needs its key; Prowlarr may not, with local auth disabled.
  const configured = Boolean(url) && (kind === "prowlarr" || Boolean(key));
  const enabled = settingFlag(settings?.indexerEnabled, configured);
  const downloaderKind = text("downloaderType").toLowerCase() || "qbittorrent";
  const downloaderUrl = text(
    downloaderKind === "transmission" ? "transmissionUrl" : "qbittorrentUrl"
  );
  return {
    indexer: enabled,
    downloader: settingFlag(
      settings?.downloaderEnabled,
      Boolean(downloaderUrl)
    ),
  };
}
