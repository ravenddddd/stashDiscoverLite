/**
 * The page pager.
 *
 * Three shapes: a compact row inside the overview header, a button-only row
 * under a list, and the standalone row with a page count. The current page and
 * the actions that change it belong to the page, so they arrive through a small
 * context rather than being read from the shared state object.
 */
import { t } from "@/lib/i18n";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { pageState as state } from "../state";

export interface PagerProps {
  /** Everything the pager draws: the count and the button row. */
  total: number;
  totalPages: number;
  perPage: number;
  /** The compact variant that sits beside a view's sub-tabs. */
  top?: boolean;
  /** A button-only row, without repeating the count. */
  plain?: boolean;
  /** How many scenes the cache had to drop, when it had to. */
  trim?: { kept: number; seen: number } | null;
}

/** The pager, as a component: it owns the page number and the repaint. */
export function Pager(props: PagerProps): unknown {
  const page = state.page;
  const go = (next: number) => {
    state.page = next;
    pageActions().render();
  };

  const nav =
    props.totalPages <= 1 ? null : (
      <div className="sdr-dp-pager">
        <button
          type="button"
          className="sdr-dp-pg"
          disabled={page <= 1}
          onClick={() => go(page - 1)}
        >
          ‹
        </button>
        {pageNumbers(page, props.totalPages).map((number) => (
          <button
            key={number}
            type="button"
            className={`sdr-dp-pg${number === page ? " on" : ""}`}
            onClick={() => go(number)}
          >
            {number}
          </button>
        ))}
        <button
          type="button"
          className="sdr-dp-pg"
          disabled={page >= props.totalPages}
          onClick={() => go(page + 1)}
        >
          ›
        </button>
      </div>
    );

  if (props.plain) {
    return nav ? <div className="sdr-dp-pagerow is-end">{nav}</div> : null;
  }
  if (props.top && !nav && !props.trim) return null;

  return (
    <div className={props.top ? "sdr-dp-headrow-pager" : "sdr-dp-pagerow"}>
      <span className="sdr-dp-pcount">
        {props.top
          ? t("dp.pager.scenes", { n: props.total })
          : t("dp.pager.page", {
              page,
              pages: props.totalPages,
              total: props.total,
            })}
      </span>
      {props.top && props.trim ? (
        <button
          type="button"
          className="sdr-dp-cachetrim"
          title={t("dp.pager.cacheTitle", {
            kept: props.trim.kept,
            seen: props.trim.seen,
          })}
          aria-label={t("dp.pager.cacheTitle", {
            kept: props.trim.kept,
            seen: props.trim.seen,
          })}
          onClick={() => pageActions().refresh()}
        >
          {t("dp.pager.cacheIncomplete")}
        </button>
      ) : null}
      {nav}
    </div>
  );
}

/** At most five page buttons, centred on the current page. */
function pageNumbers(page: number, totalPages: number): number[] {
  let start = Math.max(1, page - 2);
  const end = Math.min(totalPages, start + 4);
  if (end - start < 4) start = Math.max(1, end - 4);
  const out: number[] = [];
  for (let number = start; number <= end; number++) out.push(number);
  return out;
}
