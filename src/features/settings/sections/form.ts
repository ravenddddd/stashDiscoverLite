/**
 * The settings page's form state, shared by the cards that draw it.
 *
 * Stash keeps plugin settings as one flat map (`configuration.plugins[<id>]`),
 * and `config/plugin-settings` is an external store over it. Keeping the map
 * per card would let one card's write leave another card showing the old
 * value, so every card subscribes to the store instead and a write announces.
 *
 * The forced read that opens a visit is started here, once: the cards mount
 * together, the first one starts it and the rest join, and the last one to
 * unmount forgets it so the next visit reads again.
 */
import {
  pluginSettingsSnapshot,
  readPluginSettings,
  subscribePluginSettings,
  writePluginSettings,
} from "@/config/plugin-settings";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";

const EMPTY: Record<string, unknown> = {};

let opening: Promise<void> | null = null;
let openingUsers = 0;

/** The one forced read a visit makes; a failure is the caller's fallbacks. */
function openSettings(): Promise<void> {
  if (!opening) {
    opening = readPluginSettings(true)
      .then(() => undefined)
      .catch(() => undefined);
  }
  return opening;
}

export interface SettingsForm {
  /** The map as stored; empty before the read lands or when it failed. */
  settings: Record<string, unknown>;
  /** The read has answered (or failed): the rows may draw their controls. */
  loaded: boolean;
  save(key: string, value: unknown): void;
  /** Several keys in one write, for a control that decides them together. */
  saveMany(patch: Record<string, unknown>): void;
  /** The last write's failure, for the card that should say so. */
  note: string;
}

export function useSettingsForm(): SettingsForm {
  const snapshot = React.useSyncExternalStore(
    subscribePluginSettings,
    pluginSettingsSnapshot,
    pluginSettingsSnapshot
  );
  const [settled, setSettled] = React.useState(
    () => pluginSettingsSnapshot() !== null
  );
  const [note, setNote] = React.useState("");

  React.useEffect(() => {
    let live = true;
    openingUsers += 1;
    void openSettings().finally(() => {
      if (live) setSettled(true);
    });
    return () => {
      live = false;
      openingUsers -= 1;
      if (openingUsers === 0) opening = null;
    };
  }, []);

  const saveMany = React.useCallback((patch: Record<string, unknown>) => {
    writePluginSettings(patch)
      .then(() => setNote(""))
      .catch(() => setNote(t("dp.settings.saveFailed")));
  }, []);
  const save = React.useCallback(
    (key: string, value: unknown) => saveMany({ [key]: value }),
    [saveMany]
  );

  return {
    settings: snapshot ?? EMPTY,
    loaded: settled || snapshot !== null,
    save,
    saveMany,
    note,
  };
}
