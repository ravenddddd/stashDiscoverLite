/**
 * The drill pages: Subscribed (the subscriptions' window), Newest (the
 * source's own newest list) and Trending.
 *
 * They share their shape: the top pager, the grid and the bottom pager. What
 * differs is where the items come from and how they sort.
 *
 * Studio releases used to be a third drill page. It duplicated the Discover tab
 * on a local studio page — same question ("which of this studio's scenes am I
 * missing?"), different window — so it now lives only on the studio page.
 */
import { t } from "@/lib/i18n";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { SceneGrid, type SceneItem } from "../render/scene-cards";
import { dpPrefs, pageState as state, toNum } from "../state";
import { filterItems, sortItems } from "../ui/dom";
import { Pager, PagerIndex } from "../ui/pager";
import { errText, loadingText, StateBox } from "../ui/status";

interface DrillData {
  latest?: unknown[];
  items?: unknown[];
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

/** The drill configurations; the chrome uses the titles. */
export const DRILL: Record<string, DrillConfig> = {
  latest: {
    title: "Subscribed",
    key: "latest",
    items: (data) => data.latest || [],
    sort: "date-desc",
  },
  newest: {
    title: "Newest",
    key: "newest",
    items: (data) => data.items || [],
    sort: "date-desc",
  },
  trending: {
    title: "Trending",
    key: "trending",
    items: (data) => data.items || [],
    sort: "hot",
    inlib: true,
  },
};

export function DrillView(props: { view: string }): unknown {
  const view = props.view;
  const config = DRILL[view];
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

  const trimNote = data.cacheTrim ? (
    <button
      type="button"
      className="sdr-dp-cachetrim"
      title={t("dp.pager.cacheTitle", {
        kept: data.cacheTrim.kept,
        seen: data.cacheTrim.seen,
      })}
      aria-label={t("dp.pager.cacheTitle", {
        kept: data.cacheTrim.kept,
        seen: data.cacheTrim.seen,
      })}
      onClick={() => pageActions().refresh()}
    >
      {t("dp.pager.cacheIncomplete")}
    </button>
  ) : null;

  return (
    <>
      <PagerIndex total={all.length} perPage={perPage} byline={trimNote} />

      {!all.length ? (
        <StateBox
          kind="empty"
          message={state.search ? t("dp.drill.noMatch") : t("dp.state.empty")}
        />
      ) : (
        <SceneGrid
          items={pageItems as unknown as SceneItem[]}
          options={{ days: config.days }}
        />
      )}

      <Pager total={all.length} perPage={perPage} />
    </>
  );
}

/** Mounts the drill view into `container` (the content area, or a test). */
