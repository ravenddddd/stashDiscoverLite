/**
 * The failed Whisparr connection check, said out loud once per configuration.
 *
 * The automatic check runs when the card loads and again when the editor
 * opens; a toast for the same broken values each time is noise. A manual test
 * always says it, because the click has to answer.
 */
import { serverText } from "@/api/plugin-op";
import type { WhisparrCheck } from "@/api/whisparr";
import { t } from "@/lib/i18n";
import { discoverBridge } from "@/stores/discover-bridge";

const toasted = new Set<string>();

export function toastWhisparrFailure(
  result: WhisparrCheck,
  key: string,
  force: boolean
): void {
  if (result.state === "ok") return;
  const reason = [serverText(result.detail), serverText(result.hint)]
    .filter(Boolean)
    .join(" · ");
  if (!reason) return;
  if (!force && toasted.has(key)) return;
  toasted.add(key);
  try {
    discoverBridge().toast?.(
      t("sdl.settings.integrations.general.check.failedToast", {
        name: t("sdl.settings.integrations.whisparr"),
        message: reason,
      }),
      { variant: "danger" }
    );
  } catch {
    /* a page without the toast bridge keeps the badge's tooltip */
  }
}
