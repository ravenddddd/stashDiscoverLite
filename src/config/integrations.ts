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
import { downloaderSpec } from "@/config/downloaders";
import { indexerSpec } from "@/config/indexers";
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
  const spec = indexerSpec(kind);
  // An unknown provider is off: the backend refuses it, and a search bar
  // over a provider this build does not speak would only fail.
  const indexerEnabled = spec
    ? settingFlag(
        settings?.indexerEnabled,
        Boolean(text(spec.urlKey)) &&
          (!spec.keyRequired || Boolean(text(spec.keyKey)))
      )
    : false;
  const downloaderKind = text("downloaderType").toLowerCase();
  const downloaderSpecFound = downloaderSpec(downloaderKind);
  return {
    indexer: indexerEnabled,
    downloader: downloaderSpecFound
      ? settingFlag(
          settings?.downloaderEnabled,
          Boolean(text(downloaderSpecFound.urlKey))
        )
      : false,
  };
}
