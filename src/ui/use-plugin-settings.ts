/**
 * The plugin settings, as React state.
 *
 * `config/plugin-settings.ts` is an external store: it announces every read
 * that lands and every write, so anything drawing a setting subscribes here
 * and re-renders instead of keeping a copy that a write elsewhere would leave
 * stale. (That is what the source picker did: it cached the order at mount and
 * kept naming the old first source after the settings page reordered them.)
 */
import {
  pluginSettingsSnapshot,
  readPluginSettings,
  subscribePluginSettings,
} from "@/config/plugin-settings";
import { React } from "@/ui/react";

export function usePluginSettings(): Record<string, unknown> {
  const settings = React.useSyncExternalStore(
    subscribePluginSettings,
    pluginSettingsSnapshot,
    pluginSettingsSnapshot
  );
  React.useEffect(() => {
    // A failed read (no store, a host without the query) leaves the caller's
    // fallbacks in charge; it must not become an unhandled rejection.
    if (!settings) void readPluginSettings().catch(() => undefined);
  }, [settings]);
  return settings ?? {};
}
