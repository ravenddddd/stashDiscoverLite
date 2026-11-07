/**
 * The Discover performers view: local performers with new releases, co-stars
 * of the performers the reader follows, or the source's trending list.
 *
 * It is a grid of the same mini cards the overview uses; a search box narrows
 * by name. Opening one goes to the performer filter (local) or the floating
 * performer modal (co-star and trending).
 */
import { t } from "@/lib/i18n";
import { pageActions } from "../context";
import { followHas } from "../stores";
import { dpPrefs, dpSetPrefs, pageState as state } from "../state";
import { el } from "../ui/dom";
import { miniPerfCard } from "../ui/mini-card";
import { errText, loadingText, stateBox } from "../ui/status";
import { buildCoStars, coSub, subLatest, trendingPerfMinis } from "./overview";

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

export function renderPerformers(content: HTMLElement): void {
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
  const tabs = el("div", "sdr-dp-tabs sdr-dp-subtabs");
  const sources: Array<[PerformerSource, string]> = [
    ["local", t("dp.performers.tab.local")],
    ["co", t("dp.performers.tab.co")],
    ["hot", t("dp.performers.tab.hot")],
  ];
  for (const [id, label] of sources) {
    const button = el(
      "button",
      `sdr-dp-tab${source === id ? " on" : ""}`,
      label
    ) as HTMLButtonElement;
    button.type = "button";
    button.addEventListener("click", () => {
      dpSetPrefs({ perfSrc: id });
      pageActions().render();
    });
    tabs.appendChild(button);
  }
  content.appendChild(tabs);

  const errors = state.err as Record<string, unknown>;
  if (!latest) {
    content.appendChild(
      errors.latest
        ? stateBox("error", errText(errors.latest), () =>
            retryDataset("latest")
          )
        : stateBox("loading", loadingText())
    );
    return;
  }
  if (source === "hot" && !trendingPerf) {
    content.appendChild(
      errors.trendingPerf
        ? stateBox("error", errText(errors.trendingPerf), () =>
            retryDataset("trendingPerf")
          )
        : stateBox("loading")
    );
    return;
  }

  const query = state.search.trim().toLowerCase();
  const grid = el("div", "sdr-dp-grid mini");
  let emptyMessage = t("dp.performers.empty.none");

  if (source === "local") {
    emptyMessage = t("dp.follow.noNew");
    for (const group of latest.actorsWithNew || []) {
      const name = group.performer.name || "";
      if (query && !name.toLowerCase().includes(query)) continue;
      grid.appendChild(
        miniPerfCard({
          name,
          image: group.performer.image,
          stashId: group.performer.stashId,
          sub: subLatest(group.newest || ""),
          badge: t("dp.overview.new", { n: group.items.length }),
          badgeTitle: t("dp.overview.new", { n: group.items.length }),
          heart: followHas(group.performer.stashId),
          onClick: () => pageActions().openPerfFilter(group),
        })
      );
    }
  } else if (source === "co") {
    for (const coStar of buildCoStars()) {
      if (query && !coStar.meta.name.toLowerCase().includes(query)) continue;
      grid.appendChild(
        miniPerfCard({
          name: coStar.meta.name,
          image: coStar.meta.image,
          stashId: coStar.meta.stashId,
          sub: coSub(coStar),
          badge: t("dp.overview.coStar"),
          badgeKind: "co",
          onClick: () =>
            pageActions().openPerfModal({
              src: "co",
              stashId: coStar.meta.stashId,
              name: coStar.meta.name,
              image: coStar.meta.image,
              scenes: coStar.scenes,
              items: coStar.items,
              coWith: coStar.coWith,
            }),
        })
      );
    }
  } else {
    for (const card of trendingPerfMinis({})) grid.appendChild(card);
    if (!grid.children.length && trendingPerf?.degraded) {
      emptyMessage = t("dp.performers.empty.noHot");
    }
  }

  content.appendChild(
    grid.children.length ? grid : stateBox("empty", emptyMessage)
  );
}
