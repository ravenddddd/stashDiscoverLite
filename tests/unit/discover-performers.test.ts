// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installOverlayStubs } from "./helpers/overlay-stubs";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { setPageActions } from "@/features/discover/context";
import { pageState } from "@/features/discover/state";
import { PerformersView } from "@/features/discover/views/performers";

const render = vi.fn();
const openPerfFilter = vi.fn();
const openPerfModal = vi.fn();
const setPerformerMode = vi.fn();
const setPerformerSort = vi.fn();
const setPerformerFilter = vi.fn();
const setSearch = vi.fn();

const latest = {
  linked: [{ stashId: "p1" }],
  actorsWithNew: [
    {
      performer: { stashId: "p1", name: "A", image: "a.jpg" },
      newest: "2026-01-02",
      items: [{ scene: { release_date: "2026-01-01" } }],
    },
  ],
};

beforeEach(() => {
  installOverlayStubs();
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  pageState.d = {};
  pageState.err = {};
  pageState.search = "";
  pageState.perfSource = "co";
  pageState.perfSort = "";
  pageState.perfSortDir = "asc";
  pageState.perfGender = null;
  pageState.perfTrans = null;
  pageState.perfLib = null;
  pageState.includeUpcoming = null;
  pageState.sceneState = null;
  pageState.page = 1;
  setPageActions({
    render,
    switchView: vi.fn(),
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    setPerformerMode,
    setPerformerSort,
    setPerformerFilter,
    setIncludeUpcoming: vi.fn(),
    setSceneState: vi.fn(),
    setSearch,
    openPerfFilter,
    openPerformer: openPerfModal,
    ignoredPerformers: () => ({}),
    layoutCards: vi.fn(),
    restoreIgnore: () => true,
    toast: vi.fn(),
    callGQL: vi.fn(),
  });
  installReactDom();
});

afterEach(() => {
  cleanup();
});

describe("renderPerformers", () => {
  it("offers the three sources and remembers the choice", () => {
    pageState.d = {
      subscribed: latest,
      trendingPerf: { performers: [] },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    const tabs = [...content.querySelectorAll(".sdl-dp-modes .sdl-dp-tab")];
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Subscribed",
      "Co-starred",
      "Trending",
      "Cached",
    ]);
    (tabs[0] as HTMLButtonElement).click();
    expect(setPerformerMode).toHaveBeenCalledWith("local");
  });

  it("lists the local performers with new releases", () => {
    pageState.perfSource = "local";
    pageState.d = {
      subscribed: latest,
      trendingPerf: { performers: [] },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    const card = content.querySelector(".performer-card");
    expect(card).not.toBeNull();
    expect(card?.textContent).toContain("A");
    expect(card?.textContent).toContain("1 new");
    (card?.querySelector("a") as HTMLElement).click();
    expect(openPerfFilter).toHaveBeenCalled();
  });

  it("gives the card a real destination for a middle click", () => {
    pageState.perfSource = "local";
    pageState.d = {
      subscribed: latest,
      trendingPerf: { performers: [] },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    const link = content.querySelector(
      ".performer-card a"
    ) as HTMLAnchorElement;
    // Not "#": the browser must be able to open it in a new tab.
    expect(link.getAttribute("href")).toContain(
      "/plugins/stashDiscoverLite/performer/p1/recent"
    );
  });

  it("counts the new works and opens the page that lists them", () => {
    pageState.perfSource = "local";
    pageState.d = {
      subscribed: {
        ...latest,
        source: { endpoint: "https://javstash.org/graphql" },
        actorsWithNew: [
          {
            performer: {
              stashId: "p1",
              name: "A",
              localId: "7",
              // The library total is not what this card is about.
              sceneCount: 40,
            },
            newest: "2026-01-02",
            items: [{ scene: {} }, { scene: {} }, { scene: {} }],
          },
        ],
      },
      trendingPerf: { performers: [] },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    const link = content.querySelector("a.scene-count") as HTMLElement;
    expect(link?.textContent).toBe("3");
    expect(link?.getAttribute("href")).toContain(
      "/plugins/stashDiscoverLite/performer/p1/recent"
    );
    expect(link?.getAttribute("href")).toContain("endpoint=");
  });

  it("filters the local list by the search box", () => {
    pageState.perfSource = "local";
    pageState.d = {
      subscribed: latest,
      trendingPerf: { performers: [] },
    };
    pageState.search = "zzz";
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.querySelector(".performer-card")).toBeNull();
    expect(content.textContent).toContain("No new releases");
  });

  it("opens the modal from a co-star card", () => {
    pageState.perfSource = "co";
    pageState.d = {
      subscribed: {
        ...latest,
        actorsWithNew: [
          {
            performer: { stashId: "p1", name: "A" },
            items: [
              {
                scene: {
                  performers: [
                    { performer: { id: "p1", name: "A" } },
                    { performer: { id: "co1", name: "C1" } },
                  ],
                },
              },
            ],
          },
        ],
      },
      trendingPerf: { performers: [] },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    const card = content.querySelector(".performer-card") as HTMLElement;
    (card.querySelector("a") as HTMLElement).click();
    expect(openPerfModal).toHaveBeenCalledWith(
      expect.objectContaining({ src: "co", stashId: "co1" })
    );
  });

  it("explains a source with no trending list", () => {
    pageState.perfSource = "hot";
    pageState.d = {
      subscribed: latest,
      trendingPerf: { performers: [], degraded: true },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.textContent).toContain("no trending performers list");
  });

  it("shows the country of a co-star", () => {
    pageState.perfSource = "co";
    pageState.d = {
      subscribed: {
        ...latest,
        actorsWithNew: [
          {
            performer: { stashId: "p1", name: "A" },
            items: [
              {
                scene: {
                  performers: [
                    { performer: { id: "p1", name: "A" } },
                    {
                      performer: {
                        id: "co1",
                        name: "C1",
                        gender: "FEMALE",
                        country: "JP",
                      },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
      trendingPerf: { performers: [] },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    const country = content.querySelector(
      ".performer-card .sdl-performer-country"
    );
    expect(country?.textContent).toContain("JP");
    expect(country?.querySelector(".fi-jp")).not.toBeNull();
  });

  it("shows the country of a trending performer", () => {
    pageState.perfSource = "hot";
    pageState.d = {
      subscribed: latest,
      trendingPerf: {
        performers: [
          {
            stashId: "h1",
            name: "H",
            image: "https://box.example/h1.jpg",
            country: "JP",
            sceneCount: 3,
          },
        ],
      },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    const country = content.querySelector(
      ".performer-card .sdl-performer-country"
    );
    expect(country?.textContent).toContain("JP");
    expect(country?.querySelector(".fi-jp")).not.toBeNull();
  });

  it("uses the cached photo for a trending performer", () => {
    pageState.perfSource = "hot";
    const image = "https://box.example/h1.jpg";
    pageState.d = {
      subscribed: latest,
      trendingPerf: {
        performers: [
          {
            stashId: "h1",
            name: "H",
            image,
            imageLocal: "cache/h1.jpg",
            sceneCount: 3,
          },
        ],
      },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    const img = content.querySelector(
      ".performer-card img"
    ) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe(
      "/plugin/stashDiscoverLite/assets/cache/h1.jpg"
    );
  });

  it("shows the loading panel while a needed dataset is missing", () => {
    pageState.perfSource = "hot";
    pageState.d = { subscribed: latest };
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.querySelector(".sdl-dp-state")).not.toBeNull();
  });

  it("draws the discovery filters", () => {
    pageState.d = {
      subscribed: latest,
      trendingPerf: { performers: [] },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    const gender = content.querySelector(
      "[data-sdl-perf-gender]"
    ) as HTMLButtonElement;
    expect(gender.getAttribute("data-sdl-perf-gender")).toBe("both");
    gender.click();
    expect(setPerformerFilter).toHaveBeenCalledWith({ gender: "male" });

    const trans = content.querySelector(
      "[data-sdl-perf-trans]"
    ) as HTMLButtonElement;
    expect(trans.getAttribute("data-sdl-perf-trans")).toBe("1");
    trans.click();
    expect(setPerformerFilter).toHaveBeenCalledWith({ trans: false });
  });

  it("locks the library switch on the local list", () => {
    pageState.perfSource = "local";
    pageState.d = {
      subscribed: latest,
      trendingPerf: { performers: [] },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    const lib = content.querySelector(
      "[data-sdl-perf-lib]"
    ) as HTMLButtonElement;
    expect(lib.disabled).toBe(true);
  });

  it("narrows the local list by gender", () => {
    pageState.perfSource = "local";
    pageState.perfGender = "male";
    pageState.d = {
      subscribed: {
        ...latest,
        actorsWithNew: [
          {
            performer: {
              stashId: "p1",
              name: "A",
              gender: "FEMALE",
            },
            newest: "2026-01-02",
            items: [{ scene: {} }],
          },
        ],
      },
      trendingPerf: { performers: [] },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.querySelector(".performer-card")).toBeNull();
  });

  it("adds library co-stars when the library switch is on", () => {
    pageState.perfSource = "co";
    pageState.perfLib = true;
    pageState.d = {
      subscribed: {
        ...latest,
        linked: [{ stashId: "co1" }],
        actorsWithNew: [
          {
            performer: { stashId: "p1", name: "A" },
            items: [
              {
                scene: {
                  performers: [
                    { performer: { id: "p1", name: "A" } },
                    {
                      performer: {
                        id: "co1",
                        name: "C1",
                        gender: "FEMALE",
                      },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
      trendingPerf: { performers: [] },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.textContent).toContain("C1");
    // The library co-star does not wear the cloud; the other card may.
    const card = [...content.querySelectorAll(".performer-card")].find((node) =>
      node.textContent?.includes("C1")
    );
    expect(card?.querySelector('[title="Not in library"]')).toBeNull();
  });

  it("lists the performers the cached scenes carry", () => {
    pageState.perfSource = "cached";
    pageState.d = {
      subscribed: latest,
      cachedPerf: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [
          { stashId: "c1", name: "C1", gender: "FEMALE", sceneCount: 3 },
          { stashId: "p1", name: "P1", gender: "FEMALE", sceneCount: 2 },
        ],
      },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.textContent).toContain("C1");
    // p1 is in the linked library and the library switch is off.
    expect(content.textContent).not.toContain("P1");
    const count = content.querySelector("a.scene-count") as HTMLElement;
    expect(count?.textContent).toBe("3");
    expect(
      content.querySelector(".performer-card a")?.getAttribute("href")
    ).toContain("/plugins/stashDiscoverLite/performer/c1");
  });

  it("adds library performers to the cached list when asked", () => {
    pageState.perfSource = "cached";
    pageState.perfLib = true;
    pageState.d = {
      subscribed: latest,
      cachedPerf: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [
          { stashId: "p1", name: "P1", gender: "FEMALE", sceneCount: 2 },
        ],
      },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.textContent).toContain("P1");
  });

  it("narrows the trending list by gender and renumbers the rank", () => {
    pageState.perfSource = "hot";
    pageState.perfGender = "female";
    pageState.d = {
      subscribed: { linked: [], actorsWithNew: [] },
      trendingPerf: {
        performers: [
          {
            stashId: "h1",
            name: "F1",
            gender: "FEMALE",
            sceneCount: 3,
          },
          { stashId: "h2", name: "M1", gender: "MALE", sceneCount: 2 },
          {
            stashId: "h3",
            name: "F2",
            gender: "FEMALE",
            sceneCount: 1,
          },
        ],
      },
    };
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.textContent).toContain("F1");
    expect(content.textContent).toContain("F2");
    expect(content.textContent).not.toContain("M1");
    // The ranks are the filtered list's positions, not gaps.
    expect(content.textContent).toContain("#1");
    expect(content.textContent).toContain("#2");
  });
});
