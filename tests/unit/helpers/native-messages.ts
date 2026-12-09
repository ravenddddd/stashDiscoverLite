/**
 * Stash's own words, as the bridge would hand them over.
 *
 * Tests that render native-labelled UI (the confirm dialog's Confirm / Cancel /
 * Close, a settings dialog's Cancel, the loading sentence) need the host
 * catalog; in a unit test nothing installs it, and `tn` would answer with the
 * id.
 */
import { setNativeFormatter } from "@/lib/i18n";

const NATIVE: Record<string, string> = {
  "actions.confirm": "Confirm",
  "actions.cancel": "Cancel",
  "actions.close": "Close",
  "loading.generic": "Loading…",
};

export function installNativeMessages(): void {
  setNativeFormatter(({ id }) => NATIVE[id] ?? id);
}

export function clearNativeMessages(): void {
  setNativeFormatter(null);
}
