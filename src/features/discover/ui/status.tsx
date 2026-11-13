/**
 * The small pieces every view shows: an empty / loading / error panel, the
 * card-prefetch estimate, the post-render row trim, and the words for a
 * source failure.
 */
import { t } from "@/lib/i18n";
import { pageState } from "../state";

export { errText } from "@/lib/errors";
export type { StateKind } from "@/ui/scene-list/state";
export { StatePanel as StateBox } from "@/ui/scene-list/state";

/**
 * How many cards to build before the row trim runs.
 *
 * Deliberately optimistic: the estimate uses the narrowest plausible card
 * (180px) so a layout that fits one more column does not end up one card short.
 * The real row count comes from `trimRows` after layout.
 */
export function prefetchLimit(rows: number): number {
  const width =
    pageState.refs.content?.clientWidth ??
    pageState.refs.page?.clientWidth ??
    1200;
  const columns = Math.max(1, Math.ceil(width / 180));
  return rows * columns + 2;
}

/** The batch progress line, or null when there is nothing to say. */
export function loadingText(): string | null {
  const progress = pageState.progress;
  if (!progress || !(progress.total > 1) || progress.done >= progress.total) {
    return null;
  }
  return t("dp.loading.batches", {
    done: progress.done,
    total: progress.total,
  });
}
