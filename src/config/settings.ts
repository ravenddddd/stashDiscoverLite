import { callGQL } from "../api/stash";
import { PLUGIN_ID } from "../constants";

/**
 * This plugin's own settings, as Stash stores them.
 *
 * Stash keeps `configuration.plugins` as a map from plugin ID to that plugin's
 * settings object, with no subfields — the values are whatever the manifest
 * declared, all of them strings or booleans. An absent plugin or an absent key
 * is the same thing to the callers: the default.
 */
export type PluginSettings = Record<string, unknown>;

interface PluginsResponse {
  configuration?: {
    plugins?: Record<string, PluginSettings>;
  };
}

export async function getPluginSettings(): Promise<PluginSettings> {
  const data = await callGQL<PluginsResponse>("query{configuration{plugins}}");
  const plugins = data.configuration?.plugins ?? {};
  return plugins[PLUGIN_ID] ?? {};
}
