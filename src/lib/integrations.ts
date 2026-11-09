/**
 * The plugin's optional integrations, as one answer.
 *
 * The two switches default to "on when it was configured": an install that
 * predates a switch keeps working without a migration, and a fresh one starts
 * with them off. Both the search panel (does it draw a bar?) and the modal's
 * action row (does it draw the search button?) ask here, so the two surfaces
 * cannot disagree about what "on" means.
 */
import { settingFlag } from "@/config/plugin-settings";

export interface Integrations {
  jackett: boolean;
  downloader: boolean;
}

export function integrationsOf(
  settings: Record<string, unknown> | null | undefined
): Integrations {
  const text = (key: string): string => String(settings?.[key] ?? "").trim();
  const on = (key: string, fallback: boolean): boolean => {
    const raw = settings?.[key];
    if (raw === undefined || raw === null) return fallback;
    if (String(raw).trim() === "") return fallback;
    return settingFlag(raw);
  };
  return {
    jackett: on(
      "jackettEnabled",
      Boolean(text("jackettUrl") && text("jackettApiKey"))
    ),
    downloader: on("downloaderEnabled", Boolean(text("downloaderUrl"))),
  };
}
