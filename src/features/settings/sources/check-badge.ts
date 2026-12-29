/**
 * The connection check's badge presentation, in one place.
 *
 * The manual-check hook and the Whisparr card share the same states and
 * variants. The label is translated when the badge is built, so a locale
 * change repaints the caller.
 */
import { t } from "@/lib/i18n";

export interface ManualCheckBadge {
  variant: "secondary" | "warning" | "success" | "danger";
  text: string;
}

/** The states a connection check's badge can show. */
export type CheckBadgeState =
  | "checking"
  | "untested"
  | "stale"
  | "incomplete"
  | "ok"
  | "fail";

const BADGES: Record<
  CheckBadgeState,
  { variant: ManualCheckBadge["variant"]; key: string }
> = {
  checking: { variant: "secondary", key: "sdl.settings.general.checking" },
  untested: {
    variant: "secondary",
    key: "sdl.settings.providers.general.statusUntested",
  },
  stale: {
    variant: "warning",
    key: "sdl.settings.providers.general.statusUntested",
  },
  incomplete: {
    variant: "warning",
    key: "sdl.settings.providers.general.statusIncomplete",
  },
  ok: { variant: "success", key: "sdl.settings.providers.general.check.ok" },
  fail: { variant: "danger", key: "sdl.settings.providers.general.check.fail" },
};

/** The badge for one check state, translated when called. */
export function checkBadge(state: CheckBadgeState): ManualCheckBadge {
  const entry = BADGES[state];
  return { variant: entry.variant, text: t(entry.key) };
}
