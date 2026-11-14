// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { RequestStatsSection } from "./cache/request-stats";
import { CacheSection } from "./cache/cache-section";
import { ScraperChainSection } from "./scrapers";
import { DatabaseSection } from "./database";

import { PluginSettingsSection } from "./sections/plugin";
import { SyncSection } from "./sections/sync";
import { IgnoredEntitiesSection } from "./sections/ignored";
import { FavoritesSection } from "./sections/favorites";
import { React } from "@/ui/react";

export function SettingsView(): unknown {
  return (
    <div className="sdl-dp-settings">
      <PluginSettingsSection />

      <FavoritesSection />

      <SyncSection />

      <IgnoredEntitiesSection />

      <RequestStatsSection />

      <CacheSection />

      <ScraperChainSection />

      <DatabaseSection />
    </div>
  );
}
