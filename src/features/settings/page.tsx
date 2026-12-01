// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * The Discover page's settings, on Stash's settings layout.
 *
 * Stash's settings panels are a `setting-section` (an `h1` and a `Card`) with
 * `setting` rows: a heading and an optional sub-heading on the left, the
 * control on the right. The controls are Bootstrap's own: `Form.Control` for
 * selects and inputs, `Form.Switch` for booleans. The two stylesheet blocks
 * that shape the rows are copied into the plugin's stylesheet, because Stash
 * ships them with the settings route.
 *
 * The rows themselves are the cards below: the plugin card (sources, defaults,
 * dialog behaviour, ignored counts), the two integrations, the scan, and the
 * two refresh clocks before the subscription sync that shares one of them.
 */
import { RequestStatsSection } from "./cache/request-stats";
import { CacheSection } from "./cache/cache-section";
import { ScraperChainSection } from "./scrapers";
import { DatabaseSection } from "./database";

import { PluginSettingsSection } from "./sections/plugin";
import { IntegrationSettingsSection } from "./sections/integrations";
import { RefreshSection } from "./sections/refresh";
import { ScanSettingsSection } from "./sections/scan";
import { SyncSection } from "./sections/sync";
import { React } from "@/ui/react";

export function SettingsView(): unknown {
  return (
    <div className="sdl-dp-settings">
      <PluginSettingsSection />

      <RefreshSection />

      <SyncSection />

      <IntegrationSettingsSection />

      <ScanSettingsSection />

      <ScraperChainSection />

      <CacheSection />

      <RequestStatsSection />

      <DatabaseSection />
    </div>
  );
}
