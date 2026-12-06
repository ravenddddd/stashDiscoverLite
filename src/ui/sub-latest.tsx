/**
 * "newest <date>" for a performer card's subtitle.
 *
 * The date is highlighted, and a catalog message cannot carry markup, so the
 * label and the span are composed here. Shared by the overview's subscribed
 * module and the performers view's cards.
 */
import { t } from "@/lib/i18n";
// biome-ignore lint/correctness/noUnusedImports: JSX uses it (classic transform)
import { React } from "@/ui/react";

export function subLatest(day: string): unknown {
  const value = String(day || "—").replace(/[<>&]/g, "");
  return (
    <>
      {t("dp.overview.newest")} <span className="sdl-dp-nw">{value}</span>
    </>
  );
}
