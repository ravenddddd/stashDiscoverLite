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
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { SceneGrid, type SceneItem } from "../render/scene-cards";
import { dpPrefs, dpSetPrefs, pageState as state, toNum } from "../state";
import { filterItems, sortItems } from "../ui/dom";
import { Pager } from "../ui/pager";
import { errText, loadingText, StateBox } from "../ui/status";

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

/** The config a view renders, taking Latest's sub-tab into account. */
function configFor(view: string): DrillConfig | undefined {
  const sub = view === "latest" ? latestSub() : "";
  return view === "latest" && sub === "preview" ? DRILL.preview : DRILL[view];
}

export function DrillView(props: { view: string }): unknown {
  const view = props.view;
  const config = configFor(view);
  if (!config) return null;
  const data = state.d[config.key] as DrillData | undefined;
  if (!data) {
    const error = (state.err as Record<string, unknown>)[config.key];
    return error ? (
      <StateBox
        kind="error"
        message={errText(error)}
        retry={() => {
          (state.err as Record<string, unknown>)[config.key] = null;
          pageActions().ensureData([config.key]);
        }}
      />
    ) : (
      <StateBox kind="loading" message={loadingText()} />
    );
  }

  const sub = view === "latest" ? latestSub() : "";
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

  const subRow =
    view === "latest" ? (
      <div className="sdr-dp-tabs sdr-dp-subtabs">
        {(
          [
            ["new", t("dp.drill.released", { n: (data.latest || []).length })],
            [
              "preview",
              t("dp.drill.upcoming", { n: (data.preview || []).length }),
            ],
          ] as Array<[string, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`sdr-dp-tab${sub === id ? " on" : ""}`}
            onClick={() => {
              dpSetPrefs({ latestSub: id });
              state.page = 1;
              pageActions().render();
            }}
          >
            {label}
          </button>
        ))}
      </div>
    ) : null;
  const topPager = (
    <Pager
      top
      total={all.length}
      totalPages={totalPages}
      perPage={perPage}
      trim={data.cacheTrim}
    />
  );
  // The sub-tab and the top pager share one row; a narrow screen wraps the
  // pager onto the next line rather than spending a row on each. An empty row
  // is not rendered at all.
  const hasHeadRow = view === "latest" || totalPages > 1 || !!data.cacheTrim;

  return (
    <>
      {hasHeadRow ? (
        <div className="sdr-dp-headrow">
          {subRow}
          {topPager}
        </div>
      ) : null}

      {/* Entry points into the studio-filter view; they can fill a row on
          their own, so they stay out of the header row. */}
      {view === "studios" && data.groups?.length ? (
        <div className="sdr-dp-grpstrip">
          {data.groups.map((group, index) => (
            <button
              key={`${group.studio?.name || "?"}:${index}`}
              type="button"
              className="sdr-dp-grpchip"
              onClick={() => {
                state.studioGroup = group;
                pageActions().switchView("studioFilter");
              }}
            >
              {`${group.studio?.name || "?"} · ${group.items.length}`}
            </button>
          ))}
        </div>
      ) : null}

      {!all.length ? (
        // No favourites at all is a different answer from "no new releases".
        view === "studios" && !data.studioCount ? (
          <div className="sdr-dp-state">
            {t("dp.drill.emptyStudios")}
            <button
              type="button"
              className="sdr-dp-btn primary"
              onClick={() => {
                window.location.assign(appUrl("/studios"));
              }}
            >
              {t("dp.drill.openStudios")}
            </button>
          </div>
        ) : (
          <StateBox
            kind="empty"
            message={state.search ? t("dp.drill.noMatch") : t("dp.state.empty")}
          />
        )
      ) : (
        <SceneGrid
          items={pageItems as unknown as SceneItem[]}
          options={{ days: config.days }}
        />
      )}

      <Pager
        plain
        total={all.length}
        totalPages={totalPages}
        perPage={perPage}
      />
    </>
  );
}

/** Mounts the drill view into `container` (the content area, or a test). */
