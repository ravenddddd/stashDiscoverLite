/**
 * The armed state a switch row's connection check runs on.
 *
 * A manual success arms the automatic check for exactly these values; any
 * failure disarms it. The rules are in `auto-check.ts`; this hook joins them
 * to React and to the plugin settings store. The store subscription matters:
 * the settings dialog can arm the breaker for the values it just tested, and
 * the row must see that without a reload.
 */
import { usePluginSettings } from "@/ui/hooks/use-plugin-settings";
import { autoCheckKey, isAutoArmed, setAutoArmed } from "./auto-check";
import type { ConnectionResult } from "./connection-status";

export interface AutoCheck {
  /** Whether the automatic check may run for these values. */
  armed: boolean;
  /** Feed every answer here; the hook arms or disarms accordingly. */
  settle(result: ConnectionResult, manual: boolean): void;
}

export function useAutoCheck(id: string, fingerprint: string): AutoCheck {
  const settings = usePluginSettings();
  const key = autoCheckKey(id);
  const armed = isAutoArmed(settings, key, fingerprint);

  const remember = (next: boolean): void => {
    void setAutoArmed(key, next, fingerprint).catch(() => {
      // A failed write only means the next visit asks for a manual test again.
    });
  };

  const settle = (result: ConnectionResult, manual: boolean): void => {
    if (result.state === "ok") {
      // A manual success arms the automatic check; an automatic answer changes
      // nothing (it could only run because it was armed).
      if (manual && !armed) remember(true);
      return;
    }
    // Any failure is the ban risk: automatic checks stop until the reader
    // tests again.
    if (armed) remember(false);
  };

  return { armed, settle };
}
