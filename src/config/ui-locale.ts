/**
 * The plugin's own interface language: the browsing setting and its use.
 *
 * Stash reports its language through the i18n bridge; the picker in the
 * browsing card can override it for the plugin's text alone. The catalogs in
 * `src/messages/` are the vocabulary — a value that is not one of them is the
 * automatic choice, so a hand-edited or stale setting cannot leave the plugin
 * on a language it has no text for.
 */
import { canonicalLocale, setLocaleOverride } from "@/lib/i18n";
import type { Locale } from "@/messages";
import {
  pluginSettingsSnapshot,
  subscribePluginSettings,
} from "./plugin-settings";
import { settingText } from "./settings-registry";

/** The stored choice as a catalog code, or null for automatic. */
export function uiLocaleOf(
  settings: Record<string, unknown> | null | undefined
): Locale | null {
  return canonicalLocale(settingText(settings, "uiLocale"));
}

/**
 * Applies the language whenever the settings are read or written.
 *
 * Installed once by the plugin's wiring (`init`) rather than by the settings
 * store, which stays a plain map: the store announces after setting its
 * cache, and this subscriber is registered before any React surface mounts,
 * so the language is in effect before those subscribers render.
 */
export function installUiLocale(): void {
  subscribePluginSettings(() => {
    const settings = pluginSettingsSnapshot();
    if (settings) setLocaleOverride(uiLocaleOf(settings));
  });
}
