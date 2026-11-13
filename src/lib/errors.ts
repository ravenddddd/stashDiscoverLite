/**
 * The words for a failed source call.
 *
 * Shared by the Discover page's panels and the injected tab: the tab used to
 * print the raw `error.message`, which was neither translated nor explained.
 * The detail is always appended — it was once added only for "HTTP xxx", which
 * left every other failure reading "Unknown error".
 */
import { t } from "@/lib/i18n";

/**
 * Why a source call failed, in words.
 *
 * The detail is always appended: it used to be added only for "HTTP xxx", which
 * left every other source failure as "Unknown error" — no use to the reader or
 * to a bug report.
 */
export function errText(error: unknown): string {
  const failure = error as { sdlKind?: string; message?: string } | null;
  if (!failure) return t("dp.error.unknown");
  if (failure.sdlKind === "no-box") return t("dp.error.noBox");
  const kind = failure.sdlKind || "unknown";
  let text = t(`dp.error.${kind}`);
  // An unknown kind falls back to the key's English text; guard against that.
  if (text === `dp.error.${kind}`) text = t("dp.error.unknown");
  let detail = String(failure.message || "").trim();
  if (detail && detail !== "unknown") {
    if (detail.length > 160) detail = `${detail.slice(0, 160)}…`;
    text += ` (${detail})`;
  }
  return text;
}
