/**
 * The Refresh section: how long a source list stays fresh.
 *
 * One clock covers the newest list, the trending list and the subscription
 * sync — the heartbeat's due check, `Sync`'s per-group check and the page-open
 * check all read `recentRefreshHours`. An entity's filmography has its own
 * (`entityRefreshHours`), so opening a performer, studio or tag tab does not
 * follow the feed's interval.
 *
 * The rows are plain numbers; the default comes from the registry, never from
 * the call site.
 */
import {
  readPluginSettings,
  writePluginSetting,
} from "@/config/plugin-settings";
import {
  settingNumber,
  settingNumberClamped,
} from "@/config/settings-registry";
import { t, unitWord } from "@/lib/i18n";
import { React } from "@/ui/react";
import { Setting, SettingSection } from "../fields/setting-section";
import { NumberInput } from "../fields/number-input";

export function RefreshSection(): unknown {
  const [cfg, setCfg] = React.useState<Record<string, unknown> | null>(null);

  React.useEffect(() => {
    readPluginSettings(true)
      .then((value) => {
        setCfg(value);
      })
      .catch(() => {
        setCfg({});
      });
  }, []);

  const value = cfg ?? {};
  const number = (key: "recentRefreshHours" | "entityRefreshHours") =>
    settingNumber(value, key);
  const save = (
    key: "recentRefreshHours" | "entityRefreshHours",
    next: number
  ) => {
    const value = settingNumberClamped(key, next);
    writePluginSetting(key, value)
      .then(() => {
        setCfg((current) => ({ ...(current ?? {}), [key]: value }));
      })
      .catch(() => undefined);
  };

  return (
    <SettingSection heading={t("sdl.settings.general.refresh")}>
      <Setting
        heading={t("sdl.settings.refresh.interval")}
        sub={t("sdl.settings.refresh.interval.hint")}
      >
        <NumberInput
          value={String(number("recentRefreshHours"))}
          onApply={(next) => save("recentRefreshHours", next)}
          unit={unitWord(number("recentRefreshHours"), "hour")}
        />
      </Setting>
      <Setting
        heading={t("sdl.settings.refresh.entity")}
        sub={t("sdl.settings.refresh.entity.hint")}
      >
        <NumberInput
          value={String(number("entityRefreshHours"))}
          onApply={(next) => save("entityRefreshHours", next)}
          unit={unitWord(number("entityRefreshHours"), "hour")}
        />
      </Setting>
    </SettingSection>
  );
}
