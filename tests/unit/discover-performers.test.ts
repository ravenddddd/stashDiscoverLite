// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { setPageActions } from "@/discover/context";
import { dpSetPrefs, pageState } from "@/discover/state";
import { PerformersView } from "@/discover/views/performers";

const render = vi.fn();
const openPerfFilter = vi.fn();
const openPerfModal = vi.fn();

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
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  pageState.d = {};
  pageState.err = {};
  pageState.search = "";
  setPageActions({
    render,
    refresh: vi.fn(),
    switchView: vi.fn(),
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter,
    openPerformer: openPerfModal,
    ignoredPerformers: () => ({}),
    layoutCards: vi.fn(),
    restoreIgnore: () => true,
    toast: vi.fn(),
    callGQL: vi.fn(),
  });
  (window as unknown as { SDR?: unknown }).SDR = {
    localDateStr: () => "2026-11-07",
    cacheImage: () => undefined,
  };
  installReactDom();
});

afterEach(() => {
  cleanup();
});

describe("renderPerformers", () => {
  it("offers the three sources and remembers the choice", () => {
    pageState.d = { latest, trendingPerf: { performers: [] } };
    const content = renderTree(React.createElement(PerformersView)).container;
    const tabs = [...content.querySelectorAll(".sdr-dp-subtabs .sdr-dp-tab")];
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Local",
      "Co-starred",
      "Trending",
    ]);
    (tabs[0] as HTMLButtonElement).click();
    expect(render).toHaveBeenCalled();
  });

  it("lists the local performers with new releases", () => {
    dpSetPrefs({ perfSrc: "local" });
    pageState.d = { latest, trendingPerf: { performers: [] } };
    const content = renderTree(React.createElement(PerformersView)).container;
    const card = content.querySelector(".performer-card");
    expect(card).not.toBeNull();
    expect(card?.textContent).toContain("A");
    expect(card?.textContent).toContain("1 new");
    (card?.querySelector("a") as HTMLElement).click();
    expect(openPerfFilter).toHaveBeenCalled();
  });

  it("counts the new works and opens the page that lists them", () => {
    dpSetPrefs({ perfSrc: "local" });
    pageState.d = {
      latest: {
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
    dpSetPrefs({ perfSrc: "local" });
    pageState.d = { latest, trendingPerf: { performers: [] } };
    pageState.search = "zzz";
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.querySelector(".performer-card")).toBeNull();
    expect(content.textContent).toContain("No new releases");
  });

  it("opens the modal from a co-star card", () => {
    dpSetPrefs({ perfSrc: "co" });
    pageState.d = {
      latest: {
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
    dpSetPrefs({ perfSrc: "hot" });
    pageState.d = { latest, trendingPerf: { performers: [], degraded: true } };
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.textContent).toContain("no trending performers list");
  });

  it("shows the country of a co-star", () => {
    dpSetPrefs({ perfSrc: "co" });
    pageState.d = {
      latest: {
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
      ".performer-card .sdr-performer-country"
    );
    expect(country?.textContent).toContain("JP");
    expect(country?.querySelector(".fi-jp")).not.toBeNull();
  });

  it("shows the country of a trending performer", () => {
    dpSetPrefs({ perfSrc: "hot" });
    pageState.d = {
      latest,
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
      ".performer-card .sdr-performer-country"
    );
    expect(country?.textContent).toContain("JP");
    expect(country?.querySelector(".fi-jp")).not.toBeNull();
  });

  it("uses the cached photo for a trending performer", () => {
    dpSetPrefs({ perfSrc: "hot" });
    const image = "https://box.example/h1.jpg";
    pageState.d = {
      latest,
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
      "/plugin/stashDiscover-ravend/assets/cache/h1.jpg"
    );
  });

  it("shows the loading panel while a needed dataset is missing", () => {
    dpSetPrefs({ perfSrc: "hot" });
    pageState.d = { latest };
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.querySelector(".sdr-dp-state")).not.toBeNull();
  });
});
