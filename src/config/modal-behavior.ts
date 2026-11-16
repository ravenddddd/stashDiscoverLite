/**
 * What the scene dialog does once a scene has been marked wanted or ignored.
 *
 * A plugin setting (`modalAfter`), not a browser preference: it describes how
 * one reader works through a list, but the same reader may open the server
 * from more than one browser, and a per-browser default made the choice look
 * reset every time. The settings store reads synchronously once loaded
 * (`config/plugin-settings`) and startup starts that read; a decision made
 * before the answer lands falls back to closing, like an unset setting. The
 * settings page reads the same store through its own load.
 */
import {
  pluginSettingsSnapshot,
  writePluginSetting,
} from "@/config/plugin-settings";
import { settingDefault } from "@/config/settings-registry";

export type AfterDecision = "close" | "stay" | "next";

const KEY = "modalAfter";
const DEFAULT: AfterDecision = settingDefault("modalAfter") as AfterDecision;

/** A stored value, however it was spelled; anything unknown closes. */
export function parseAfterDecision(value: unknown): AfterDecision {
  const text = String(value ?? "")
    .trim()
    .toLowerCase();
  if (text === "stay") return "stay";
  if (text === "next") return "next";
  return DEFAULT;
}

/** The saved choice; "close" while the settings are still loading. */
export function afterDecision(): AfterDecision {
  return parseAfterDecision(pluginSettingsSnapshot()?.[KEY]);
}

/** Saves the choice; the caller shows and rolls back the control. */
export function setAfterDecision(value: AfterDecision): Promise<void> {
  return writePluginSetting(KEY, value);
}
