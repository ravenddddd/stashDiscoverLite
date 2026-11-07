/**
 * The page pager.
 *
 * Three shapes: a compact row inside the overview header, a button-only row
 * under a list, and the standalone row with a page count. The current page and
 * the actions that change it belong to the page, so they arrive through a small
 * context rather than being read from the shared state object.
 */
import { t } from "@/lib/i18n";
import { el } from "./dom";

/** `el` returns an HTMLElement; the pager only builds buttons. */
function button(className: string, text: string): HTMLButtonElement {
  const node = el("button", className, text) as HTMLButtonElement;
  node.type = "button";
  return node;
}

export interface PagerContext {
  page(): number;
  setPage(page: number): void;
  render(): void;
  refresh(): void;
}

export interface PagerOptions {
  /** The compact variant that sits in the overview header. */
  top?: boolean;
  /** A button-only row, without repeating the count. */
  plain?: boolean;
  /** How many scenes the cache had to drop, when it had to. */
  trim?: { kept: number; seen: number } | null;
}

export function pagerNav(
  totalPages: number,
  ctx: PagerContext
): HTMLElement | null {
  if (totalPages <= 1) return null;
  const pager = el("div", "sdr-dp-pager");
  const page = ctx.page();

  const previous = button("sdr-dp-pg", "‹");
  previous.disabled = page <= 1;
  previous.addEventListener("click", () => {
    ctx.setPage(ctx.page() - 1);
    ctx.render();
  });
  pager.appendChild(previous);

  let start = Math.max(1, page - 2);
  const end = Math.min(totalPages, start + 4);
  if (end - start < 4) start = Math.max(1, end - 4);
  for (let number = start; number <= end; number++) {
    const pageButton = button(
      `sdr-dp-pg${number === page ? " on" : ""}`,
      String(number)
    );
    pageButton.addEventListener("click", () => {
      ctx.setPage(number);
      ctx.render();
    });
    pager.appendChild(pageButton);
  }

  const next = button("sdr-dp-pg", "›");
  next.disabled = page >= totalPages;
  next.addEventListener("click", () => {
    ctx.setPage(ctx.page() + 1);
    ctx.render();
  });
  pager.appendChild(next);
  return pager;
}

export function pagerBar(
  view: string,
  total: number,
  totalPages: number,
  perPage: number,
  options: PagerOptions,
  ctx: PagerContext
): HTMLElement | null {
  void view;
  void perPage;
  const pager = pagerNav(totalPages, ctx);
  if (options.plain) {
    if (!pager) return null;
    const row = el("div", "sdr-dp-pagerow is-end");
    row.appendChild(pager);
    return row;
  }
  if (options.top && !pager && !options.trim) return null;

  const bar = el(
    "div",
    options.top ? "sdr-dp-headrow-pager" : "sdr-dp-pagerow"
  );
  // The compact row leaves the page number to the highlighted button and the
  // count to the header; only the row of buttons is added here.
  bar.appendChild(
    el(
      "span",
      "sdr-dp-pcount",
      options.top
        ? t("dp.pager.scenes", { n: total })
        : t("dp.pager.page", {
            page: ctx.page(),
            pages: totalPages,
            total,
          })
    )
  );
  // The only visible signal that the cache was trimmed; the detail goes in the
  // title, because two counts side by side would contradict each other.
  if (options.top && options.trim) {
    const chip = button("sdr-dp-cachetrim", t("dp.pager.cacheIncomplete"));
    chip.title = t("dp.pager.cacheTitle", {
      kept: options.trim.kept,
      seen: options.trim.seen,
    });
    chip.setAttribute("aria-label", chip.title);
    chip.addEventListener("click", () => ctx.refresh());
    bar.appendChild(chip);
  }
  if (pager) bar.appendChild(pager);
  return bar;
}
