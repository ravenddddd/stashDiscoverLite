/**
 * The quiet note beside the list's controls.
 *
 * Two facts, in the same words wherever a windowed list is drawn: how many
 * rows the stored source pages can answer right now, and when its head was
 * last confirmed against the source. The injected tab draws it from its view
 * model, the Discover scene-feed views from the read's extent — the sentence is
 * one, so the two cannot drift apart.
 */
import { ageText } from "@/lib/relative-time";
import { t } from "@/lib/i18n";

export function listNoteText(input: {
  /** Rows the stored source pages hold. */
  cached: number;
  /** When the head was confirmed; 0 when it never was. */
  confirmedAt?: number;
  /**
   * What is happening to the list right now: a re-read that keeps its rows
   * (`refreshing`) or one that failed (`failed`). The age of the head is not
   * worth saying in either — the reader wants to know the list is moving.
   */
  phase?: "refreshing" | "failed";
}): string {
  const second =
    input.phase === "refreshing"
      ? t("sdl.scenes.list.status.refreshing")
      : input.phase === "failed"
        ? t("sdl.scenes.list.status.failed")
        : input.confirmedAt
          ? t("sdl.scenes.list.status.confirmed", {
              age: ageText(Date.now() - input.confirmedAt),
            })
          : t("sdl.scenes.list.status.unconfirmed");
  return [
    t("sdl.scenes.list.status.cached", { cached: input.cached }),
    second,
  ].join(" · ");
}
