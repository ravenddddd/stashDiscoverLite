/**
 * The Discover performers view: local performers with new releases, co-stars
 * of the performers the reader follows, or the source's trending list.
 *
 * It is a grid of the same mini cards the overview uses; a search box narrows
 * by name. Opening one goes to the performer filter (local) or the floating
 * performer modal (co-star and trending).
 */
import { t } from "@/lib/i18n";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { followHas } from "../stores";
import { dpPrefs, dpSetPrefs, pageState as state } from "../state";
import { MiniGrid, type MiniCardOptions } from "../ui/mini-card";
import { errText, loadingText, StateBox } from "../ui/status";
import { buildCoStars, coSub, subLatest, trendingPerfCards } from "./overview";

type PerformerSource = "local" | "co" | "hot";

function chooseSource(): PerformerSource {
  const stored = String(dpPrefs().perfSrc ?? "");
  return stored === "local" || stored === "co" || stored === "hot"
    ? stored
    : "co";
}

/** Clears a dataset's error and asks for a refetch. */
function retryDataset(key: string): void {
  (state.err as Record<string, unknown>)[key] = null;
  pageActions().ensureData([key]);
}

export function PerformersView(): unknown {
  const latest = state.d.latest as
    | {
        actorsWithNew?: Array<{
          performer: { name: string; image?: string; stashId: string };
          items: unknown[];
          newest?: string;
        }>;
        linked?: unknown[];
      }
    | undefined;
  const trendingPerf = state.d.trendingPerf as
    | { performers?: unknown[]; degraded?: boolean }
    | undefined;
  const source = chooseSource();

  // English labels are short on purpose: the tabs must not overflow on a
  // narrow screen and are allowed to wrap.
  const tabs = (
    <div className="sdr-dp-tabs sdr-dp-subtabs">
      {(
        [
          ["local", t("dp.performers.tab.local")],
          ["co", t("dp.performers.tab.co")],
          ["hot", t("dp.performers.tab.hot")],
        ] as Array<[PerformerSource, string]>
      ).map(([id, label]) => (
        <button
          key={id}
          type="button"
          className={`sdr-dp-tab${source === id ? " on" : ""}`}
          onClick={() => {
            dpSetPrefs({ perfSrc: id });
            pageActions().render();
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );

  const errors = state.err as Record<string, unknown>;
  if (!latest) {
    return (
      <>
        {tabs}
        {errors.latest ? (
          <StateBox
            kind="error"
            message={errText(errors.latest)}
            retry={() => retryDataset("latest")}
          />
        ) : (
          <StateBox kind="loading" message={loadingText()} />
        )}
      </>
    );
  }
  if (source === "hot" && !trendingPerf) {
    return (
      <>
        {tabs}
        {errors.trendingPerf ? (
          <StateBox
            kind="error"
            message={errText(errors.trendingPerf)}
            retry={() => retryDataset("trendingPerf")}
          />
        ) : (
          <StateBox kind="loading" />
        )}
      </>
    );
  }

  const query = state.search.trim().toLowerCase();
  const cards: MiniCardOptions[] = [];
  let emptyMessage = t("dp.performers.empty.none");

  if (source === "local") {
    emptyMessage = t("dp.follow.noNew");
    for (const group of latest.actorsWithNew || []) {
      const name = group.performer.name || "";
      if (query && !name.toLowerCase().includes(query)) continue;
      cards.push({
        name,
        image: group.performer.image,
        stashId: group.performer.stashId,
        sub: subLatest(group.newest || ""),
        badge: t("dp.overview.new", { n: group.items.length }),
        badgeTitle: t("dp.overview.new", { n: group.items.length }),
        heart: followHas(group.performer.stashId),
        onClick: () => {
          pageActions().openPerfFilter(group);
        },
      });
    }
  } else if (source === "co") {
    for (const coStar of buildCoStars()) {
      if (query && !coStar.meta.name.toLowerCase().includes(query)) continue;
      cards.push({
        name: coStar.meta.name,
        image: coStar.meta.image,
        stashId: coStar.meta.stashId,
        sub: coSub(coStar),
        badge: t("dp.overview.coStar"),
        badgeKind: "co",
        onClick: () => {
          pageActions().openPerfModal({
            src: "co",
            stashId: coStar.meta.stashId,
            name: coStar.meta.name,
            image: coStar.meta.image,
            scenes: coStar.scenes,
            items: coStar.items,
            coWith: coStar.coWith,
          });
        },
      });
    }
  } else {
    cards.push(...trendingPerfCards({}));
    if (!cards.length && trendingPerf?.degraded) {
      emptyMessage = t("dp.performers.empty.noHot");
    }
  }

  return (
    <>
      {tabs}
      {cards.length ? (
        <MiniGrid cards={cards} />
      ) : (
        <StateBox kind="empty" message={emptyMessage} />
      )}
    </>
  );
}

/** Mounts the performers view into `container` (the content area, or a test). */
