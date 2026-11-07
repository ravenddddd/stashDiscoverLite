/**
 * The small pieces every view shows: an empty / loading / error panel, the
 * card-prefetch estimate, the post-render row trim, and the words for a
 * source failure.
 */
import { t } from "@/lib/i18n";
import { pageState } from "../state";
import { el } from "./dom";

export type StateKind = "loading" | "error" | "empty" | null | undefined;

/** The panel a view shows instead of its content. */
export function stateBox(
  kind: StateKind,
  message?: string | null,
  retry?: (() => void) | null
): HTMLElement {
  const box = el("div", "sdr-dp-state");
  if (kind === "loading") {
    box.innerHTML =
      '<span class="sdr-dp-loading-dots"><i></i><i></i><i></i></span><div>' +
      (message || t("dp.state.loading")) +
      "</div>";
  } else if (kind === "error") {
    box.innerHTML = message || t("dp.state.error");
    const button = el(
      "button",
      "sdr-dp-retry",
      t("dp.state.retry")
    ) as HTMLButtonElement;
    button.type = "button";
    button.onclick = () => retry?.();
    box.appendChild(button);
  } else {
    box.innerHTML = message || t("dp.state.empty");
  }
  return box;
}

/**
 * How many cards to build before the row trim runs.
 *
 * Deliberately optimistic: the estimate uses the narrowest plausible card
 * (180px) so a layout that fits one more column does not end up one card short.
 * The real row count comes from `trimRows` after layout.
 */
export function prefetchLimit(rows: number): number {
  const width = pageState.refs.content?.clientWidth ?? 1200;
  const columns = Math.max(1, Math.ceil(width / 180));
  return rows * columns + 2;
}

/** Keeps `rows` visual rows: counts the first row's cards, then trims. */
export function trimRows(grid: HTMLElement | null, rows: number): void {
  if (!grid?.children.length) return;
  const children = Array.prototype.slice.call(grid.children) as HTMLElement[];
  const top = children[0]?.offsetTop ?? 0;
  let columns = 0;
  for (const child of children) {
    if (child.offsetTop === top) columns++;
    else break;
  }
  if (columns < 1) columns = 1;
  const keep = columns * rows;
  if (children.length > keep) {
    for (const child of children.slice(keep)) child.remove();
  }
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

/**
 * Why a source call failed, in words.
 *
 * The detail is always appended: it used to be added only for "HTTP xxx", which
 * left every other source failure as "Unknown error" — no use to the reader or
 * to a bug report.
 */
export function errText(error: unknown): string {
  const failure = error as { sdrKind?: string; message?: string } | null;
  if (!failure) return t("dp.error.unknown");
  if (failure.sdrKind === "no-box") return t("dp.error.noBox");
  const kind = failure.sdrKind || "unknown";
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
