// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { t } from "@/lib/i18n";
import {
  ImportFavoritesSection,
  type ImportFavoritesResult,
} from "@/features/entity/import-favorites";
import { discoverBridge } from "@/stores/discover-bridge";
import { SettingSection } from "../fields/setting-section";
import { reloadDatasets } from "./shared";
import { React } from "@/ui/react";

/** `SelectSetting` from Stash: a `Form.Control` rendered as a select. */
export function FavoritesSection(): unknown {
  return (
    <SettingSection heading={t("dp.favorites.heading")}>
      <ImportFavoritesSection
        onDone={(result: ImportFavoritesResult) => {
          discoverBridge().toast?.(
            result.skipped
              ? t("dp.favorites.doneSkipped", {
                  n: result.subscribed,
                  skipped: result.skipped,
                })
              : t("dp.favorites.done", { n: result.subscribed })
          );
          reloadDatasets();
        }}
      />
    </SettingSection>
  );
}
