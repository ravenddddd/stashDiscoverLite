// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/discover/context";
import { dpSetPrefs, pageState } from "@/discover/state";
import {
  buildCoStars,
  coStat,
  coSub,
  MODULE_DEFS,
  mergeTrendPreview,
  moduleOrder,
  moduleShown,
  moveModule,
  overviewRows,
  renderOverview,
} from "@/discover/views/overview";

const render = vi.fn();

beforeEach(() => {
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  pageState.d = {};
  pageState.err = {};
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
    cacheImage: (img: HTMLImageElement) => {
      img.src = "x";
    },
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
  };
});

describe("module order", () => {
  it("starts with every module in the default order", () => {
    expect(moduleOrder()).toEqual(MODULE_DEFS.map((def) => def.id));
  });

  it("appends missing modules and drops unknown ids", () => {
    dpSetPrefs({ order: ["latest", "ghost", "actors"] });
    expect(moduleOrder()).toEqual([
      "latest",
      "actors",
      "trending",
      "preview",
      "studios",
      "performers",
    ]);
  });

  it("moves a module one place and stops at the ends", () => {
    moveModule("trending", -1);
    expect(moduleOrder()[1]).toBe("trending");
    expect(render).toHaveBeenCalled();

    dpSetPrefs({ order: ["actors", "latest"] });
    moveModule("actors", -1);
    expect(moduleOrder()[0]).toBe("actors");
  });

  it("reads visibility and rows from the preferences", () => {
    expect(moduleShown("actors")).toBe(true);
    dpSetPrefs({ modules: { actors: false } });
    expect(moduleShown("actors")).toBe(false);

    expect(overviewRows().latest).toBe(2);
    dpSetPrefs({ rows: { latest: 3 } });
    expect(overviewRows().latest).toBe(3);
    dpSetPrefs({ rows: { latest: 9 } });
    expect(overviewRows().latest).toBe(2);
  });

  it("shares the row count of the pair when they are merged", () => {
    expect(mergeTrendPreview()).toBe(true);
    dpSetPrefs({ rows: { trending: 3, preview: 1 } });
    expect(overviewRows().preview).toBe(3);

    dpSetPrefs({ mergeTrendPreview: false });
    expect(overviewRows().preview).toBe(1);
  });
});

describe("renderOverview", () => {
  it("shows the hidden-modules panel when nothing is enabled", () => {
    dpSetPrefs({
      modules: Object.fromEntries(MODULE_DEFS.map((def) => [def.id, false])),
    });
    const content = document.createElement("div");
    renderOverview(content);
    expect(content.querySelector(".sdr-dp-state")?.textContent).toContain(
      "All modules are hidden"
    );
  });

  it("renders a section per shown module with its loading state", () => {
    const content = document.createElement("div");
    renderOverview(content);
    const sections = content.querySelectorAll(".sdr-dp-sec");
    expect(sections.length).toBeGreaterThan(3);
    expect(content.querySelector(".sdr-dp-loading-dots")).not.toBeNull();
  });

  it("pairs trending and upcoming in one row", () => {
    const content = document.createElement("div");
    renderOverview(content);
    expect(content.querySelector(".sdr-dp-duo")).not.toBeNull();
  });
});

describe("co-stars", () => {
  const latest = {
    source: { endpoint: "https://javstash.org/graphql" },
    linked: [{ stashId: "p1" }],
    actorsWithNew: [
      {
        performer: { stashId: "p1", name: "A" },
        items: [
          {
            scene: {
              performers: [
                { performer: { id: "p1", name: "A" } },
                {
                  performer: { id: "co1", name: "C1", images: [{ url: "c1" }] },
                },
              ],
            },
          },
          {
            scene: {
              performers: [
                { performer: { id: "co1", name: "C1" } },
                { performer: { id: "co2", name: "C2" } },
              ],
            },
          },
        ],
      },
    ],
  };

  it("derives the co-stars outside the library, by scene count", () => {
    pageState.d = { latest };
    const coStars = buildCoStars();
    expect(coStars.map((c) => c.meta.stashId)).toEqual(["co1", "co2"]);
    expect(coStars[0]?.scenes).toBe(2);
    expect(coStars[0]?.meta.image).toBe("c1");
    expect(coStars[0]?.coWith).toEqual([{ name: "A", n: 2 }]);
  });

  it("says who they appeared with", () => {
    expect(
      coSub({
        meta: {} as never,
        scenes: 2,
        items: [],
        coWith: [{ name: "A", n: 2 }],
      })
    ).toBe("with A");
    expect(
      coSub({
        meta: {} as never,
        scenes: 2,
        items: [],
        coWith: [
          { name: "A", n: 2 },
          { name: "B", n: 1 },
        ],
      })
    ).toBe("with A +1");
    expect(coSub({ meta: {} as never, scenes: 1, items: [], coWith: [] })).toBe(
      "Co-star"
    );
    expect(coStat({ coWith: [{ name: "A" }], scenes: 4 })).toBe(
      "with A · 4 scenes"
    );
    expect(coStat({ coWith: [], scenes: 4 })).toBe("in 4 scenes");
  });
});
