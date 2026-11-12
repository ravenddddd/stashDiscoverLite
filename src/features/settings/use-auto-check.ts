/**
 * The armed state a switch row's connection check runs on.
 *
 * A manual success arms the automatic check for exactly these values; any
 * failure disarms it. The rules are in `auto-check.ts`; this hook joins them
 * to React and to the plugin settings store.
 */
import { readPluginSettings } from "@/config/plugin-settings";
import { React } from "@/ui/react";
import { autoCheckKey, isAutoArmed, setAutoArmed } from "./auto-check";
import type { ConnectionResult } from "./connection-status";

export interface AutoCheck {
  /** Whether the automatic check may run for these values. */
  armed: boolean;
  /** Feed every answer here; the hook arms or disarms accordingly. */
  settle(result: ConnectionResult, manual: boolean): void;
}

export function useAutoCheck(id: string, fingerprint: string): AutoCheck {
  const key = autoCheckKey(id);
  const [armed, setArmed] = React.useState(false);

  // The values are the question: a change (or a new visit) re-reads whether
  // this exact configuration was armed.
  React.useEffect(() => {
    let alive = true;
    readPluginSettings()
      .then((settings) => {
        if (alive) setArmed(isAutoArmed(settings, key, fingerprint));
      })
      .catch(() => {
        if (alive) setArmed(false);
      });
    return () => {
      alive = false;
    };
  }, [key, fingerprint]);

  const remember = (next: boolean): void => {
    setArmed(next);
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
