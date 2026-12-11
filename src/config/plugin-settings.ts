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

/** One plugin's settings: the flat map Stash stores for its ID. */
export type PluginSettings = Record<string, unknown>;

/**
 * The settings are also a React external store: the pages that draw them
 * subscribe with `useSyncExternalStore` (see `ui/hooks/use-plugin-settings`)
 * instead of keeping a copy that a write elsewhere would leave stale.
 */
const listeners = new Set<() => void>();

function announce(): void {
  for (const listener of listeners) listener();
}

export function subscribePluginSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The loaded settings, or null before the first read. */
export function pluginSettingsSnapshot(): PluginSettings | null {
  return cache;
}

let cache: PluginSettings | null = null;
let pending: Promise<PluginSettings> | null = null;

/**
 * Store a map and announce it to the subscribers.
 *
 * The cache is set before the announce, so a subscriber that applies a
 * reading preference from the map (`config/ui-locale`) sees the new value.
 */
function publish(next: PluginSettings): void {
  cache = next;
  announce();
}

interface PluginsResponse {
  configuration?: { plugins?: Record<string, PluginSettings> };
}

export async function readPluginSettings(
  force = false
): Promise<PluginSettings> {
  if (cache && !force) return cache;
  if (pending && !force) return pending;
  pending = callGQL<PluginsResponse>("query{configuration{plugins}}")
    .then((data) => {
      const next = data?.configuration?.plugins?.[PLUGIN_ID] ?? {};
      publish(next);
      return next;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

/**
 * The settings, or an empty map when the first read fails.
 *
 * A budget or a scope is decoration on the call it rides with; the backend's
 * own defaults answer when the map cannot be read.
 */
export async function readPluginSettingsOrEmpty(): Promise<PluginSettings> {
  try {
    return await readPluginSettings();
  } catch {
    return {};
  }
}

/**
 * Writes are serialized because `configurePlugin` replaces the whole map:
 * two read-modify-write passes started from the same snapshot would each
 * send their own key plus the old rest, and the later response silently
 * drops the other one. The queue makes the second pass read the first
 * pass's result.
 */
let writeQueue: Promise<void> = Promise.resolve();

/**
 * Read-modify-write one key; the rest of the map is sent back as it was.
 *
 * The read is forced (not the cached map): a write is the one moment the
 * caller cannot afford to miss a value set elsewhere — another browser, or
 * a write that queued behind this one.
 */
export function writePluginSetting(key: string, value: unknown): Promise<void> {
  return writePluginSettings({ [key]: value });
}

/**
 * Several keys in one pass, for a control that decides them together (a
 * provider and its switch). Two single-key writes would still be correct —
 * the queue serializes them — but the page would redraw between them, with
 * the pair half-applied.
 */
export function writePluginSettings(
  patch: Record<string, unknown>
): Promise<void> {
  return writePluginSettingsMerged(() => patch);
}

/**
 * A read-modify-write for a setting whose value is one map (a JSON payload).
 *
 * A caller that reads the map before joining the queue can overwrite another
 * reader's slice: both base their write on the same snapshot. The mutator
 * runs inside the queue, after the forced read, so the merge sees every write
 * that preceded it.
 */
export function writePluginSettingsMerged(
  mutate: (current: PluginSettings) => Record<string, unknown>
): Promise<void> {
  const next = writeQueue.then(() => performWrite(mutate));
  writeQueue = next.catch(() => undefined);
  return next;
}

async function performWrite(
  patch:
    | Record<string, unknown>
    | ((current: PluginSettings) => Record<string, unknown>)
): Promise<void> {
  const current = await readPluginSettings(true);
  const changes = typeof patch === "function" ? patch(current) : patch;
  const next = { ...current, ...changes };
  await callGQL(
    "mutation($id:ID!,$input:Map!){configurePlugin(plugin_id:$id,input:$input)}",
    { id: PLUGIN_ID, input: next }
  );
  publish(next);
}

/** Tests and a settings reload after an external change. */
export function resetPluginSettingsCache(): void {
  cache = null;
  pending = null;
}

/**
 * A boolean setting, however it was stored.
 *
 * The map is untyped: a switch writes a real boolean, an older value or a
 * hand edit can be `"true"` or `"1"`. Everything that reads a BOOLEAN setting
 * goes through this so the spellings agree.
 */
export function settingFlag(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  // Unset, and a value that is only spaces, both mean "the default answers":
  // a switch that was cleared is not the same thing as one switched off.
  const text = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!text) return fallback;
  return text === "true" || text === "1";
}
