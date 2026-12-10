/**
 * The Refresh section: how long a source list stays fresh, and how much of
 * the newest and trending lists the plugin keeps.
 *
 * One clock covers the newest list, the trending list and the subscription
 * sync — the heartbeat's due check, `Sync`'s per-group check and the page-open
 * check all read `recentRefreshHours`. An entity's filmography has its own
 * (`entityRefreshHours`), so opening a performer, studio or tag tab does not
 * follow the feed's interval.
 *
 * Each view list has its own switch and row count: off hides the list and
 * stops reading it, and the count is how many rows the list holds (the
 * filters only change what it shows). The rows are plain numbers; the
 * default comes from the registry, never from the call site.
 */
import {
  settingBool,
  settingNumber,
  settingNumberClamped,
} from "@/config/settings-registry";
import { t, unitWord } from "@/lib/i18n";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";
import { Setting, SettingSection } from "../fields/setting-section";
import { NumberInput } from "../fields/number-input";
import { Switch } from "./controls";
import { useSettingsForm } from "./form";

type HourKey = "recentRefreshHours" | "entityRefreshHours";
type RowsKey = "latestRows" | "trendRows";
type FlagKey = "latestEnabled" | "trendEnabled";

export function RefreshSection(): unknown {
  // The page's shared form state: one subscription to the settings store, an
  // optimistic value while a write is in flight, and the failure note.
  const { settings, save, note } = useSettingsForm();
  const number = (key: HourKey | RowsKey) => settingNumber(settings, key);
  const flag = (key: FlagKey) => settingBool(settings, key);
  const saveNumber = (key: HourKey | RowsKey, next: number) =>
    save(key, settingNumberClamped(key, next));
  // Each list is one row: the count behind its switch, the switch itself.
  const list = (
    label: string,
    id: string,
    rowsKey: RowsKey,
    flagKey: FlagKey
  ) => (
    <Setting heading={label} sub={t("sdl.settings.refresh.list.hint")}>
      <span className="sdl-dp-setting-controls">
        <NumberInput
          value={String(number(rowsKey))}
          onApply={(next) => saveNumber(rowsKey, next)}
          disabled={!flag(flagKey)}
        />
        <Switch
          id={id}
          checked={flag(flagKey)}
          onChange={(on) => save(flagKey, on)}
        />
      </span>
    </Setting>
  );

  return (
    <SettingSection heading={t("sdl.settings.general.refresh")}>
      <Setting
        heading={t("sdl.settings.refresh.interval")}
        sub={t("sdl.settings.refresh.interval.hint")}
      >
        <NumberInput
          value={String(number("recentRefreshHours"))}
          onApply={(next) => saveNumber("recentRefreshHours", next)}
          unit={unitWord(number("recentRefreshHours"), "hour")}
        />
      </Setting>
      <Setting
        heading={t("sdl.settings.refresh.entity")}
        sub={t("sdl.settings.refresh.entity.hint")}
      >
        <NumberInput
          value={String(number("entityRefreshHours"))}
          onApply={(next) => saveNumber("entityRefreshHours", next)}
          unit={unitWord(number("entityRefreshHours"), "hour")}
        />
      </Setting>
      {list(
        t("sdl.scenes.mode.latest"),
        "sdl-dp-latest-enabled",
        "latestRows",
        "latestEnabled"
      )}
      {list(
        t("sdl.scenes.mode.trending"),
        "sdl-dp-trend-enabled",
        "trendRows",
        "trendEnabled"
      )}
      {note ? <Setting heading="">{note}</Setting> : null}
    </SettingSection>
  );
}
