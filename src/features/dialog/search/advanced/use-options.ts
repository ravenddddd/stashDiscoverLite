/**
 * The panel's advanced options and hidden columns, with their stored copy.
 *
 * The stored shape is keyed by this scene's source and the indexer provider: a
 * site id means nothing to the other provider. Writes are debounced so ticking
 * five categories does not make five settings writes; unmount and a
 * source/provider change flush what is pending.
 */
import { pluginSettingsSnapshot } from "@/config/plugin-settings";
import { type ColumnKey } from "./columns";
import { type SearchAdvanced } from "./model";
import {
  advancedFor,
  readPrefs,
  readSource,
  saveAdvancedState,
  sourceKeyOf,
  type IndexerProvider,
} from "./storage";
import { React } from "@/ui/react";
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";

export function useSearchOptions(
  sceneEndpoint: string,
  provider: IndexerProvider
): {
  advanced: SearchAdvanced;
  hiddenColumns: ColumnKey[];
  updateAdvanced(next: SearchAdvanced): void;
  updateHiddenColumns(next: ColumnKey[]): void;
} {
  const settings = usePluginSettings();
  const [advanced, setAdvanced] = React.useState<SearchAdvanced>(() =>
    advancedFor(
      readSource(settings, sceneEndpoint),
      readPrefs(settings),
      provider
    )
  );
  const [hiddenColumns, setHiddenColumns] = React.useState<ColumnKey[]>(
    () => readPrefs(settings).hiddenColumns
  );

  // Writes are debounced: ticking five categories should not make five
  // `configurePlugin` writes. Unmount, and a provider/source change, flush.
  const pendingSave = React.useRef<{
    endpoint: string;
    provider: IndexerProvider;
    advanced: SearchAdvanced;
    hiddenColumns: ColumnKey[];
  } | null>(null);
  const saveTimer = React.useRef<number | null>(null);

  const flushAdvanced = React.useCallback(() => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const pending = pendingSave.current;
    if (!pending) return;
    pendingSave.current = null;
    void saveAdvancedState(
      pending.endpoint,
      pending.provider,
      pending.advanced,
      pending.hiddenColumns
    );
  }, []);

  const scheduleSave = React.useCallback(
    (next: SearchAdvanced, columns: ColumnKey[]) => {
      pendingSave.current = {
        endpoint: sceneEndpoint,
        provider,
        advanced: next,
        hiddenColumns: columns,
      };
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(flushAdvanced, 550);
    },
    [sceneEndpoint, provider, flushAdvanced]
  );

  React.useEffect(() => () => flushAdvanced(), [flushAdvanced]);

  // The settings arrive after the first render; hydrate once. After that the
  // panel is the writer, so another tab's change is not followed (the next
  // change here would overwrite it anyway).
  const settingsReady = pluginSettingsSnapshot() !== null;
  const sceneProviderKey = `${sourceKeyOf(sceneEndpoint)}|${provider}`;
  const loadedKey = React.useRef("");
  const needsLoad = React.useRef(true);
  React.useEffect(() => {
    if (loadedKey.current !== sceneProviderKey) {
      flushAdvanced();
      loadedKey.current = sceneProviderKey;
      needsLoad.current = true;
      // Another source is another selection: drop the one on screen until
      // the stored slice answers, so the old ids never reach a new request.
      setAdvanced((previous) => ({
        ...previous,
        categories: [],
        indexers: [],
      }));
    }
    if (!needsLoad.current || !settingsReady) return;
    needsLoad.current = false;
    const prefs = readPrefs(settings);
    setAdvanced(
      advancedFor(readSource(settings, sceneEndpoint), prefs, provider)
    );
    setHiddenColumns(prefs.hiddenColumns);
  }, [sceneProviderKey, settings, settingsReady, flushAdvanced]);

  const updateAdvanced = (next: SearchAdvanced) => {
    setAdvanced(next);
    scheduleSave(next, hiddenColumns);
  };

  const updateHiddenColumns = (next: ColumnKey[]) => {
    setHiddenColumns(next);
    let nextAdvanced = advanced;
    // A header that just disappeared must not keep ordering invisible rows.
    if (advanced.sortKey && next.includes(advanced.sortKey)) {
      nextAdvanced = { ...advanced, sortKey: "" };
      setAdvanced(nextAdvanced);
    }
    scheduleSave(nextAdvanced, next);
  };

  return { advanced, hiddenColumns, updateAdvanced, updateHiddenColumns };
}
