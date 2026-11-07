/**
 * The drill pages: Latest (with its Released / Upcoming sub-tab), Trending and
 * Studio releases.
 *
 * The three share their shape: a header row with the sub-tab and the top pager,
 * an optional strip of studio chips, the grid and the bottom pager. What differs
 * is where the items come from and how they sort.
 */
import { t } from "@/lib/i18n";
import { appUrl } from "@/lib/url";
import { pageActions } from "../context";
import { sceneGrid } from "../render/scene-grid";
import { dpPrefs, dpSetPrefs, pageState as state, toNum } from "../state";
import { type PagerContext, pagerBar } from "../ui/pager";
import { el, filterItems, sortItems } from "../ui/dom";
import { errText, loadingText, stateBox } from "../ui/status";

interface DrillData {
  latest?: unknown[];
  preview?: unknown[];
  items?: unknown[];
  groups?: Array<{ studio?: { name?: string }; items: unknown[] }>;
  studioCount?: number;
  cacheTrim?: { kept: number; seen: number } | null;
}

interface DrillConfig {
  title: string;
  key: string;
  items(data: DrillData): unknown[];
  sort: string;
  days?: boolean;
  inlib?: boolean;
}

/** The four drill configurations; the chrome uses the titles. */
export const DRILL: Record<string, DrillConfig> = {
  latest: {
    title: "Latest",
    key: "latest",
    items: (data) => data.latest || [],
    sort: "date-desc",
  },
  preview: {
    title: "Upcoming",
    key: "latest",
    items: (data) => data.preview || [],
    sort: "date-asc",
    days: true,
  },
  trending: {
    title: "Trending",
    key: "trending",
    items: (data) => data.items || [],
    sort: "hot",
    inlib: true,
  },
  studios: {
    title: "Studio releases",
    key: "studios",
    items: (data) => data.items || [],
    sort: "date-desc",
  },
};

/** Which sub-tab Latest is showing. */
export function latestSub(): "new" | "preview" {
  return dpPrefs().latestSub === "preview" ? "preview" : "new";
}

/** The pager's view of the page: read the number, set it, repaint. */
function pagerContext(): PagerContext {
  return {
    page: () => state.page,
    setPage: (next) => {
      state.page = next;
    },
    render: () => pageActions().render(),
    refresh: () => pageActions().refresh(),
  };
}

export function renderDrill(content: HTMLElement, view: string): void {
  const sub = view === "latest" ? latestSub() : "";
  const config =
    view === "latest" && sub === "preview"
      ? (DRILL.preview as DrillConfig)
      : (DRILL[view] as DrillConfig | undefined);
  if (!config) return;
  const data = state.d[config.key] as DrillData | undefined;
  if (!data) {
    const error = (state.err as Record<string, unknown>)[config.key];
    content.appendChild(
      error
        ? stateBox("error", errText(error), () =>
            pageActions().ensureData([config.key])
          )
        : stateBox("loading", loadingText())
    );
    return;
  }

  const prefs = dpPrefs();
  const sort = state.sort || config.sort;
  const perPage = toNum(prefs.perPage, 24);
  const all = sortItems(
    filterItems(config.items(data) as never, state.search),
    sort
  );
  const totalPages = Math.max(1, Math.ceil(all.length / perPage));
  if (state.page > totalPages) state.page = 1;
  const start = (state.page - 1) * perPage;
  const pageItems = all.slice(start, start + perPage);

  // The sub-tab and the top pager share one row; a narrow screen wraps the
  // pager onto the next line rather than spending a row on each.
  const headRow = el("div", "sdr-dp-headrow");
  if (view === "latest") {
    const subRow = el("div", "sdr-dp-tabs sdr-dp-subtabs");
    const tabs: Array<[string, string]> = [
      ["new", t("dp.drill.released", { n: (data.latest || []).length })],
      ["preview", t("dp.drill.upcoming", { n: (data.preview || []).length })],
    ];
    for (const [id, label] of tabs) {
      const button = el(
        "button",
        `sdr-dp-tab${sub === id ? " on" : ""}`,
        label
      ) as HTMLButtonElement;
      button.type = "button";
      button.addEventListener("click", () => {
        dpSetPrefs({ latestSub: id });
        state.page = 1;
        pageActions().render();
      });
      subRow.appendChild(button);
    }
    headRow.appendChild(subRow);
  }
  const topPager = pagerBar(
    view,
    all.length,
    totalPages,
    perPage,
    { top: true, trim: data.cacheTrim },
    pagerContext()
  );
  if (topPager) headRow.appendChild(topPager);
  if (headRow.firstChild) content.appendChild(headRow);

  // The studio chips are entry points into the studio-filter view; they can
  // fill a row on their own, so they stay out of the header row.
  if (view === "studios" && data.groups?.length) {
    const strip = el("div", "sdr-dp-grpstrip");
    for (const group of data.groups) {
      const chip = el(
        "button",
        "sdr-dp-grpchip",
        `${group.studio?.name || "?"} · ${group.items.length}`
      ) as HTMLButtonElement;
      chip.type = "button";
      chip.addEventListener("click", () => {
        state.studioGroup = group;
        pageActions().switchView("studioFilter");
      });
      strip.appendChild(chip);
    }
    content.appendChild(strip);
  }

  if (!all.length) {
    // No favourites at all is a different answer from "no new releases".
    if (view === "studios" && !data.studioCount) {
      const empty = stateBox("empty", t("dp.drill.emptyStudios"));
      const open = el(
        "button",
        "sdr-dp-btn primary",
        t("dp.drill.openStudios")
      ) as HTMLButtonElement;
      open.type = "button";
      open.addEventListener("click", () => {
        window.location.assign(appUrl("/studios"));
      });
      empty.appendChild(open);
      content.appendChild(empty);
    } else {
      content.appendChild(
        stateBox(
          "empty",
          state.search ? t("dp.drill.noMatch") : t("dp.state.empty")
        )
      );
    }
  } else {
    content.appendChild(
      sceneGrid(pageItems as never, { days: config.days, allowList: true })
    );
  }
  const bottomPager = pagerBar(
    view,
    all.length,
    totalPages,
    perPage,
    { plain: true },
    pagerContext()
  );
  if (bottomPager) content.appendChild(bottomPager);
  pageActions().layoutCards();
}
