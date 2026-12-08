/**
 * Stash's dialog words, as the bridge would hand them over.
 *
 * Tests that click native-labelled buttons (the confirm dialog's Confirm /
 * Cancel / Close, or a settings dialog's Cancel) need the host catalog; in a
 * unit test nothing installs it, and `tn` would answer with the id.
 */
import { setNativeFormatter } from "@/lib/i18n";

const NATIVE: Record<string, string> = {
  "actions.confirm": "Confirm",
  "actions.cancel": "Cancel",
  "actions.close": "Close",
};

export function installNativeMessages(): void {
  setNativeFormatter(({ id }) => NATIVE[id] ?? id);
}

export function clearNativeMessages(): void {
  setNativeFormatter(null);
}
