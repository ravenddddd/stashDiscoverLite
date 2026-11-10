/**
 * The Discover performers view: local performers with new releases, co-stars
 * of the performers the reader subscribes to, or the source's trending list.
 *
 * It is a grid of the same mini cards the overview uses; a search box narrows
 * by name. Opening one goes to the performer filter (local) or the floating
 * performer modal (co-star and trending).
 */
import { t } from "@/lib/i18n";
import { discoverPerformerPath } from "@/lib/url";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
import { React } from "@/ui/react";
import { pageActions } from "../context";
import { dpPrefs, dpSetPrefs, pageState as state } from "../state";
import { MiniGrid, type MiniCardOptions } from "../ui/mini-card";
import { errText, loadingText, StateBox } from "../ui/status";
import { Tabs } from "../ui/tabs";
import { buildCoStars, subLatest, trendingPerfCards } from "./overview";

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
          performer: {
            name: string;
            image?: string;
            stashId: string;
            sceneCount?: number;
            imageCount?: number;
            localId?: string | null;
            gender?: string | null;
            birthDate?: string | null;
            country?: string | null;
            /** The local record's state; the card wears it as a mark. */
            state?: "subscribed" | "ignored" | null;
          };
          items: unknown[];
          newest?: string;
        }>;
        linked?: unknown[];
        source?: { endpoint?: string };
      }
    | undefined;
  const trendingPerf = state.d.trendingPerf as
    | { performers?: unknown[]; degraded?: boolean }
    | undefined;
  const source = chooseSource();

  // English labels are short on purpose: the tabs must not overflow on a
  // narrow screen and are allowed to wrap.
  const tabs = (
    <Tabs
      className="sdr-dp-subtabs"
      active={source}
      onSelect={(id) => {
        dpSetPrefs({ perfSrc: id });
        pageActions().render();
      }}
      entries={[
        { id: "local", label: t("dp.performers.tab.local") },
        { id: "co", label: t("dp.performers.tab.co") },
        { id: "hot", label: t("dp.performers.tab.hot") },
      ]}
    />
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
    emptyMessage = t("dp.performers.empty.new");
    for (const group of latest.actorsWithNew || []) {
      const name = group.performer.name || "";
      if (query && !name.toLowerCase().includes(query)) continue;
      const count = group.items.length;
      cards.push({
        name,
        image: group.performer.image,
        stashId: group.performer.stashId,
        gender: group.performer.gender,
        birthDate: group.performer.birthDate,
        country: group.performer.country,
        sub: subLatest(group.newest || ""),
        badge: t("dp.overview.new", { n: count }),
        badgeTone: "new",
        // On this card the count is the new works: that is what the reader is
        // looking at, and the page it opens lists exactly them.
        sceneCount: count,
        sceneCountUrl: discoverPerformerPath(
          group.performer.stashId,
          latest.source?.endpoint,
          "recent"
        ),
        sceneCountTitle: t("dp.card.newWorks", { n: count }),
        imageCount: group.performer.imageCount,
        localId: group.performer.localId,
        inLibrary: true,
        state: group.performer.state,
        onOpen: () => {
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
        gender: coStar.meta.gender,
        birthDate: coStar.meta.birthDate,
        country: coStar.meta.country,
        partners: coStar.coWith,
        badge: t("dp.overview.coStar"),
        badgeTone: "co",
        sceneCount: coStar.scenes,
        inLibrary: false,
        onOpen: () => {
          pageActions().openPerformer({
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
