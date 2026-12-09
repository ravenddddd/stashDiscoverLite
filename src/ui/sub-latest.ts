/**
 * "newest <date>" for a performer card's metadata line.
 *
 * The date is part of the message, so a translation can place it where its
 * grammar wants it. Shared by the overview's subscribed module and the
 * performers view's cards.
 */
import { t } from "@/lib/i18n";

export function subLatest(day: string): string {
  return t("sdl.performers.card.popover.newest", {
    date: String(day || "—").replace(/[<>&]/g, ""),
  });
}
