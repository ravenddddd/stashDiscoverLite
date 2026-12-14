/**
 * One connection-test answer, keyed by the values that were sent.
 *
 * Editing the draft while a test runs leaves the new values untested; the
 * row's automatic check is armed from the same fingerprint (`id`), and a
 * provider with its own failure wording passes `onFailure`. Whether a check
 * was automatic or manual is only the `run(manual)` flag.
 */
import { pluginErrorMessage, serverText } from "@/api/plugin-op";
import { t } from "@/lib/i18n";
import { React } from "@/ui/react";
import { autoCheckKey, setAutoArmed } from "./auto-check";
import { toastCheckFailure } from "./check-toast";
import type { ConnectionResult } from "./connection-status";

export interface ManualCheckBadge {
  variant: "info" | "secondary" | "warning" | "success" | "danger";
  text: string;
}

export function useManualCheck<T extends ConnectionResult, A = void>(options: {
  /** The provider id the automatic check is stored under; omit to skip. */
  id?: string;
  /** The fingerprint of the values on screen; an answer belongs to its own. */
  fingerprint: string;
  /** The row's latest answer: the dialog opens on the state the row shows. */
  known?: T;
  /** Runs the provider's probe with the values on screen now. */
  check(arg?: A): Promise<T>;
  /** The provider's name, for the generic failure toast. */
  name?: string;
  /** The provider's own failure wording; `manual` is the click's force. */
  onFailure?(result: T, key: string, manual: boolean): void;
}): {
  answer: T | null;
  tested: boolean;
  canSave: boolean;
  failure: string;
  badge: ManualCheckBadge;
  checking: boolean;
  run(manual?: boolean, arg?: A): Promise<void>;
} {
  const latest = React.useRef(options);
  latest.current = options;
  const [answer, setAnswer] = React.useState<{
    result: T;
    key: string;
  } | null>(
    options.known ? { result: options.known, key: options.fingerprint } : null
  );
  const [checking, setChecking] = React.useState(false);

  // Stable, so an automatic check can depend on it; the values it reads are
  // the ones on screen when the call is made.
  const run = React.useCallback((manual = false, arg?: A): Promise<void> => {
    const current = latest.current;
    const key = current.fingerprint;
    const record = (result: T): void => {
      setAnswer({ result, key });
      if (current.id) {
        void setAutoArmed(
          autoCheckKey(current.id),
          result.state === "ok",
          key
        ).catch(() => undefined);
      }
      if (result.state === "ok") return;
      if (current.onFailure) current.onFailure(result, key, manual);
      else toastCheckFailure(current.name ?? "", result.detail, result.hint);
    };
    setChecking(true);
    return current
      .check(arg)
      .then(record)
      .catch((error: unknown) => {
        record({
          state: "fail",
          detail: pluginErrorMessage(error),
        } as T);
      })
      .finally(() => setChecking(false));
  }, []);

  const tested =
    answer !== null && answer.key === options.fingerprint && !checking;
  const canSave = tested && answer?.result.state === "ok";
  const failure =
    tested && answer?.result.state !== "ok"
      ? [serverText(answer?.result.detail), serverText(answer?.result.hint)]
          .filter(Boolean)
          .join(" · ")
      : "";
  const badge = checking
    ? {
        variant: "info" as const,
        text: t("sdl.settings.general.checking"),
      }
    : !answer
      ? {
          variant: "secondary" as const,
          text: t("sdl.settings.providers.general.statusUntested"),
        }
      : !tested
        ? {
            variant: "warning" as const,
            text: t("sdl.settings.providers.general.statusUntested"),
          }
        : answer.result.state === "ok"
          ? {
              variant: "success" as const,
              text: t("sdl.settings.providers.general.check.ok"),
            }
          : {
              variant: "danger" as const,
              text: t("sdl.settings.providers.general.check.fail"),
            };

  return {
    answer: answer?.result ?? null,
    tested,
    canSave,
    failure,
    badge,
    checking,
    run,
  };
}
