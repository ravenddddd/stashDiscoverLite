// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * What a finished download does: the scan that adds it to the library, and
 * the metadata the source is allowed to write once it is there.
 */
import { settingFlag } from "@/config/plugin-settings";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { Setting, SettingSection } from "../fields/setting-section";
import { ImportIdentifySetting } from "../import/import-identify";
import { Switch } from "./controls";
import { useSettingsForm } from "./form";

export function ScanSettingsSection(): unknown {
  const { settings, save, note } = useSettingsForm();

  return (
    <SettingSection heading={t("dp.settings.scanSection")}>
      <Setting
        heading={t("dp.settings.autoScan")}
        sub={t("dp.settings.autoScanHint")}
      >
        <Switch
          id="sdl-dp-auto-scan"
          checked={settingFlag(settings.autoScan)}
          onChange={(on) => save("autoScan", on)}
        />
      </Setting>
      <Setting
        heading={t("dp.settings.importMetadata")}
        sub={t("dp.settings.importMetadataHint")}
      >
        <Switch
          id="sdl-dp-import-metadata"
          checked={settingFlag(settings.importMetadata)}
          onChange={(on) => save("importMetadata", on)}
        />
      </Setting>
      <Setting
        heading={t("dp.settings.importOptions")}
        sub={t("dp.settings.importOptionsHint")}
      >
        <ImportIdentifySetting />
      </Setting>
      <Setting
        heading={t("dp.settings.importGenerate")}
        sub={t("dp.settings.importGenerateHint")}
      >
        <Switch
          id="sdl-dp-import-generate"
          checked={settingFlag(settings.importGenerate)}
          onChange={(on) => save("importGenerate", on)}
        />
      </Setting>
      {note ? <Setting heading="">{note}</Setting> : null}
    </SettingSection>
  );
}
