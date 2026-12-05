/**
 * A failed manual connection test, said once: the badge keeps the state, the
 * toast answers the click.
 */
import { serverText, type ServerText } from "@/api/plugin-op";
import { t } from "@/lib/i18n";
import { discoverBridge } from "@/stores/discover-bridge";

export function toastCheckFailure(
  name: string,
  detail?: ServerText,
  hint?: ServerText
): void {
  const reason = [serverText(detail), serverText(hint)]
    .filter(Boolean)
    .join(" · ");
  if (!reason) return;
  try {
    discoverBridge().toast?.(
      t("sdl.settings.integrations.general.check.failedToast", {
        name,
        message: reason,
      }),
      { variant: "danger" }
    );
  } catch {
    /* a page without the toast bridge keeps the badge's tooltip */
  }
}
