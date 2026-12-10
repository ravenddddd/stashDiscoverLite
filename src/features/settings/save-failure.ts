/**
 * The one wording and variant for a failed settings write.
 *
 * The control reverts itself, so the toast is the page's whole report; every
 * save path uses this, not a per-call sentence.
 */
import { t } from "@/lib/i18n";
import { toast } from "@/ui/toast";

export function toastSaveFailed(): void {
  toast(t("sdl.settings.general.saveFailed"), { variant: "danger" });
}
