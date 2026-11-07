// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/discover/context";
import { dpSetPrefs, pageState } from "@/discover/state";
import { DRILL, latestSub, renderDrill } from "@/discover/views/drill";

const render = vi.fn();

function scene(id: number) {
  return {
    endpoint: "https://javstash.org/graphql",
    scene: {
      id: String(id),
      code: `C-${id}`,
      release_date: `2026-01-${String((id % 28) + 1).padStart(2, "0")}`,
      title: `S ${id}`,
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  pageState.d = {};
  pageState.err = {};
  pageState.search = "";
  pageState.page = 1;
  pageState.sort = "";
  setPageActions({
    render,
    paintFollowCounts: vi.fn(),
    refresh: vi.fn(),
    switchView: vi.fn(),
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerfModal: vi.fn(),
    ignoredPerformers: () => ({}),
    pollFollows: vi.fn(),
    layoutCards: vi.fn(),
    applyBadgePrefs: vi.fn(),
    isPerformerIgnored: () => false,
    restoreIgnore: () => true,
    toast: vi.fn(),
    callGQL: vi.fn(),
  });
  (window as unknown as { SDR?: unknown }).SDR = {
    buildSceneCard: () => {
      const card = document.createElement("div");
      card.className = "scene-card";
      const section = document.createElement("div");
      section.className = "thumbnail-section";
      card.appendChild(section);
      return card;
    },
    buildSceneTable: () => document.createElement("div"),
    localDateStr: () => "2026-11-07",
    cacheImage: () => undefined,
  };
});

describe("the drill view", () => {
  it("shows the loading panel without its dataset", () => {
    const content = document.createElement("div");
    renderDrill(content, "latest");
    expect(content.querySelector(".sdr-dp-loading-dots")).not.toBeNull();
  });

  it("offers the two sub-tabs on latest and remembers the choice", () => {
    pageState.d = { latest: { latest: [scene(1)], preview: [scene(2)] } };
    const content = document.createElement("div");
    renderDrill(content, "latest");

    const tabs = [...content.querySelectorAll(".sdr-dp-subtabs .sdr-dp-tab")];
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Released · 1",
      "Upcoming · 1",
    ]);
    (tabs[1] as HTMLButtonElement).click();
    expect(latestSub()).toBe("preview");
    expect(pageState.page).toBe(1);
    expect(render).toHaveBeenCalled();
  });

  it("switches to the preview configuration", () => {
    dpSetPrefs({ latestSub: "preview" });
    // The countdown badge only appears for a date still ahead of today.
    const upcoming = scene(2);
    upcoming.scene.release_date = "2027-01-05";
    pageState.d = { latest: { latest: [scene(1)], preview: [upcoming] } };
    const content = document.createElement("div");
    renderDrill(content, "latest");
    expect(DRILL.preview?.days).toBe(true);
    expect(content.querySelector(".sdr-overlay-days")).not.toBeNull();
  });

  it("pages the list", () => {
    dpSetPrefs({ perPage: 2 });
    pageState.d = { latest: { latest: [scene(1), scene(2), scene(3)] } };
    const content = document.createElement("div");
    renderDrill(content, "latest");
    expect(content.querySelectorAll(".scene-card")).toHaveLength(2);
    expect(content.querySelector(".sdr-dp-pager")).not.toBeNull();
  });

  it("reports an empty search, and an empty window differently", () => {
    pageState.d = { latest: { latest: [scene(1)] } };
    pageState.search = "nothing-matches";
    const searched = document.createElement("div");
    renderDrill(searched, "latest");
    expect(searched.textContent).toContain("No matching scenes");

    pageState.search = "";
    pageState.d = { latest: { latest: [] } };
    const empty = document.createElement("div");
    renderDrill(empty, "latest");
    expect(empty.textContent).toContain("Nothing here yet");
  });

  it("points at Stash when no studio is favourited", () => {
    pageState.d = { studios: { items: [], studioCount: 0 } };
    const content = document.createElement("div");
    renderDrill(content, "studios");
    expect(content.textContent).toContain("No favorited studios yet");
    expect(content.querySelector(".sdr-dp-btn.primary")).not.toBeNull();
  });

  it("renders the studio chips", () => {
    pageState.d = {
      studios: {
        items: [scene(1)],
        studioCount: 1,
        groups: [{ studio: { name: "DAHLIA" }, items: [scene(1)] }],
      },
    };
    const content = document.createElement("div");
    renderDrill(content, "studios");
    expect(content.querySelector(".sdr-dp-grpchip")?.textContent).toBe(
      "DAHLIA · 1"
    );
  });
});
