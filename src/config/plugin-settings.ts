/**
 * The plugin's own settings, read and written.
 *
 * Stash keeps them as a flat map (`configuration.plugins[<id>]`), and
 * `configurePlugin` **replaces** that map rather than merging into it — so a
 * write must send the whole current map, or it silently deletes every key the
 * caller did not repeat.
 */
import { callGQL } from "@/api/stash";
import { PLUGIN_ID } from "@/constants";

type Settings = Record<string, unknown>;

let cache: Settings | null = null;
let pending: Promise<Settings> | null = null;

interface PluginsResponse {
  configuration?: { plugins?: Record<string, Settings> };
}

export async function readPluginSettings(force = false): Promise<Settings> {
  if (cache && !force) return cache;
  if (pending && !force) return pending;
  pending = callGQL<PluginsResponse>("query{configuration{plugins}}")
    .then((data) => {
      cache = data?.configuration?.plugins?.[PLUGIN_ID] ?? {};
      return cache;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** Read-modify-write one key; the rest of the map is sent back as it was. */
export async function writePluginSetting(
  key: string,
  value: unknown
): Promise<void> {
  const current = await readPluginSettings(true);
  const next = { ...current, [key]: value };
  await callGQL(
    "mutation($id:ID!,$input:Map!){configurePlugin(plugin_id:$id,input:$input)}",
    { id: PLUGIN_ID, input: next }
  );
  cache = next;
}

/** Tests and a settings reload after an external change. */
export function resetPluginSettingsCache(): void {
  cache = null;
  pending = null;
}
