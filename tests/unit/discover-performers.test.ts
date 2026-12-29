// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installOverlayStubs } from "./helpers/overlay-stubs";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { usePluginSettingsStore } from "@/config/plugin-settings";
import { setPageActions } from "@/features/core/context";
import type { PerformerSource } from "@/config/performer-list";

import { PerformersView } from "@/features/performers/view";
import {
  seedPageDatasets,
  seedPageErrors,
  setPageQuery,
} from "./helpers/page-store";

vi.mock("@/config/plugin-settings", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/config/plugin-settings")>();
  return {
    ...actual,
    readPluginSettings: () =>
      Promise.resolve(actual.usePluginSettingsStore.getState().settings),
    readPluginSettingsOrEmpty: () =>
      Promise.resolve(actual.usePluginSettingsStore.getState().settings ?? {}),
  };
});

const openPerformerFilter = vi.fn();
const openPerfModal = vi.fn();
const setPerformerMode = vi.fn();
const setPerformerSort = vi.fn();
const setPerformerFilter = vi.fn();
const setSearch = vi.fn();
const setPage = vi.fn();
const loadDataset = vi.fn();

function localRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    localId: "7",
    name: "A",
    image: "a.jpg",
    favorite: false,
    gender: "FEMALE",
    birthDate: "1990-01-01",
    country: "JP",
    sceneCount: 1,
    newest: "2026-01-02",
    state: "subscribed",
    inLibrary: true,
    rank: null,
    ...overrides,
  };
}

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
  usePluginSettingsStore.setState({ settings: null });
  window.history.replaceState({}, "", "/");
  seedPageDatasets({});
  seedPageErrors({});
  setPageQuery({ search: "" });
  setPageQuery({ performerSource: "co" });
  setPageQuery({ performerSort: "" });
  setPageQuery({ performerSortDir: "asc" });
  setPageQuery({ page: 1 });
  setPageQuery({ criteria: [] });
  setPageActions({
    switchView: vi.fn(),
    ensureData: vi.fn(),
    setPerformerMode,
    setPerformerSort,
    setPerformerFilter,
    setIncludeUpcoming: vi.fn(),
    setSceneState: vi.fn(),
    setSearch,
    setPage,
    loadDataset,
    openPerformerFilter,
    openPerformer: openPerfModal,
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
    seedPageDatasets({
      subscribed: latest,
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    const tabs = [...content.querySelectorAll(".sdl-dp-modes .sdl-dp-tab")];
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Subscribed (recent)",
      "Co-starred",
      "Trending performers",
      "Cached",
    ]);
    (tabs[0] as HTMLButtonElement).click();
    expect(setPerformerMode).toHaveBeenCalledWith("local");
  });

  it("seeds the saved defaults when the address names no filter", () => {
    usePluginSettingsStore.setState({
      settings: { performerFilter: { gender: ["Female"] } },
    });
    setPageQuery({ performerSource: "cached" });
    renderTree(React.createElement(PerformersView));
    expect(setPerformerFilter).toHaveBeenCalled();
  });

  it("leaves an address's own criteria alone instead of seeding defaults", () => {
    // A back step returns to an address that names a filter and a page. The
    // view mounts before the page's own address sync runs, so an empty
    // `state.criteria` must not be read as "no filter chosen".
    usePluginSettingsStore.setState({
      settings: { performerFilter: { gender: ["Female"] } },
    });
    setPageQuery({ performerSource: "cached" });
    window.history.replaceState(
      {},
      "",
      "/plugins/stashDiscoverLite/performers?mode=cached&p=3&c=" +
        encodeURIComponent(
          JSON.stringify({
            type: "library",
            modifier: "INCLUDES",
            value: ["remote"],
          })
        )
    );
    renderTree(React.createElement(PerformersView));
    expect(setPerformerFilter).not.toHaveBeenCalled();
  });

  it("draws the rows the store answered for the local list", () => {
    setPageQuery({ performerSource: "local" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [localRow({ sceneCount: 1 })],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    const card = content.querySelector(".performer-card");
    expect(card).not.toBeNull();
    expect(card?.textContent).toContain("A");
    expect(card?.textContent).toContain("1 new");
  });

  it("gives the card a real destination for a middle click", () => {
    setPageQuery({ performerSource: "local" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [localRow()],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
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
    setPageQuery({ performerSource: "local" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        // The library total is not what this card is about: the number is
        // the new works the store counted.
        performers: [localRow({ sceneCount: 3 })],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    const link = content.querySelector("a.scene-count") as HTMLElement;
    expect(link?.textContent).toBe("3");
    expect(link?.getAttribute("href")).toContain(
      "/plugins/stashDiscoverLite/performer/p1/recent"
    );
    expect(link?.getAttribute("href")).toContain("endpoint=");
  });

  it("draws the window the store searched, not a local name filter", () => {
    setPageQuery({ performerSource: "local" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [localRow()],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    // The store narrows `q`; the view draws what came back even when the box
    // holds a term (a local filter would drop it a second time).
    setPageQuery({ search: "zzz" });
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.querySelector(".performer-card")).not.toBeNull();
  });

  it.each([
    ["co", { id: "co1", name: "C1", coWith: [] }, "costars"],
    ["hot", { id: "h1", name: "H1", rank: 3 }, "hot"],
  ])("opens the page from a %s card on its tab", (mode, row, tab) => {
    setPageQuery({ performerSource: mode as PerformerSource });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [localRow(row)],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    const card = content.querySelector(".performer-card") as HTMLElement;
    (card.querySelector("a") as HTMLElement).click();
    expect(openPerfModal).toHaveBeenCalledWith(
      expect.objectContaining({ stashId: row.id }),
      tab
    );
  });

  it("draws no message for a source with no trending list", () => {
    setPageQuery({ performerSource: "hot" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [],
        total: 0,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    // An empty list is drawn as an empty grid, the way Stash draws its own.
    expect(
      content.querySelector(".LoadingIndicator, .ErrorMessage, .sdl-list-empty")
    ).toBeNull();
    expect(content.querySelectorAll(".performer-card")).toHaveLength(0);
  });

  it("shows the country of a co-star", () => {
    setPageQuery({ performerSource: "co" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [
          localRow({ id: "co1", name: "C1", country: "JP", coWith: [] }),
        ],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    const country = content.querySelector(
      ".performer-card .sdl-performer-country"
    );
    expect(country?.textContent).toContain("JP");
    expect(country?.querySelector(".fi-jp")).not.toBeNull();
  });

  it("shows the country of a trending performer", () => {
    setPageQuery({ performerSource: "hot" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [
          localRow({
            id: "h1",
            name: "H",
            country: "JP",
            sceneCount: 3,
            rank: 1,
          }),
        ],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    const country = content.querySelector(
      ".performer-card .sdl-performer-country"
    );
    expect(country?.textContent).toContain("JP");
    expect(country?.querySelector(".fi-jp")).not.toBeNull();
  });

  it("prefers the library's portrait the read attached", () => {
    setPageQuery({ performerSource: "local" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [
          localRow({ libraryImage: "/performer/7/image?t=1780745790" }),
        ],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    const img = content.querySelector(
      ".performer-card img"
    ) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("/performer/7/image?t=1780745790");
  });

  it("uses the cached photo for a trending performer", () => {
    setPageQuery({ performerSource: "hot" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [
          localRow({
            id: "h1",
            name: "H",
            image: "https://box.example/h1.jpg",
            imageLocal: "cache/h1.jpg",
            sceneCount: 3,
            rank: 1,
          }),
        ],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    const img = content.querySelector(
      ".performer-card img"
    ) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe(
      "/plugin/stashDiscoverLite/assets/cache/h1.jpg"
    );
  });

  it("shows the loading panel while the list is missing", () => {
    setPageQuery({ performerSource: "hot" });
    seedPageDatasets({});
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.querySelector(".LoadingIndicator")).not.toBeNull();
  });

  it("keeps the sidebar shell mounted while a filter read runs", () => {
    // A filter change clears the dataset; the sidebar and the list shell stay
    // in the tree so the page does not re-lay-out for one frame.
    setPageQuery({ performerSource: "local" });
    seedPageDatasets({});
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.querySelector(".sidebar.sdl-filter-sidebar")).not.toBeNull();
    expect(content.querySelector(".sdl-filter-pane-content")).not.toBeNull();
  });

  it("offers the filter stack's button and chips", () => {
    setPageQuery({ performerSource: "local" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [localRow()],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    setPageQuery({
      criteria: [
        JSON.stringify({ type: "name", modifier: "INCLUDES", value: "a" }),
      ],
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.querySelector(".filter-button")).not.toBeNull();
    expect(content.querySelector(".filter-tags")).not.toBeNull();
  });

  it("draws the gendered window the store answered", () => {
    // The gender bucket narrows the list in the store; the view draws the
    // window it came back with instead of filtering it again.
    setPageQuery({ performerSource: "local" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [localRow({ gender: "FEMALE" })],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.querySelector(".performer-card")).not.toBeNull();
  });

  it("keeps a library co-star out of the cloud", () => {
    setPageQuery({ performerSource: "co" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [
          localRow({ id: "co1", name: "C1", inLibrary: true, coWith: [] }),
        ],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.textContent).toContain("C1");
    // The library co-star does not wear the cloud; the other card may.
    const card = [...content.querySelectorAll(".performer-card")].find((node) =>
      node.textContent?.includes("C1")
    );
    expect(card?.querySelector('[title="Not in library"]')).toBeNull();
  });

  it("draws the cached performers the store answered", () => {
    setPageQuery({ performerSource: "cached" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [
          localRow({
            id: "c1",
            name: "C1",
            sceneCount: 3,
            imageLocal: "",
          }),
        ],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.textContent).toContain("C1");
    const count = content.querySelector("a.scene-count") as HTMLElement;
    expect(count?.textContent).toBe("3");
    expect(
      content.querySelector(".performer-card a")?.getAttribute("href")
    ).toContain("/plugins/stashDiscoverLite/performer/c1");
  });

  it("keeps a library cached performer out of the cloud", () => {
    setPageQuery({ performerSource: "cached" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [localRow({ id: "p1", name: "P1", inLibrary: true })],
        total: 1,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.textContent).toContain("P1");
    const card = [...content.querySelectorAll(".performer-card")].find((node) =>
      node.textContent?.includes("P1")
    );
    expect(card?.querySelector('[title="Not in library"]')).toBeNull();
  });

  it("keeps the store's ranks on the trending window", () => {
    // The bucket is applied by the store before sorting and paging; a rank
    // that survives the narrowing stays with its row (so a filtered list may
    // show a gap).
    setPageQuery({ performerSource: "hot" });
    seedPageDatasets({
      performers: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [
          localRow({
            id: "h1",
            name: "F1",
            gender: "FEMALE",
            sceneCount: 3,
            rank: 1,
          }),
          localRow({
            id: "h3",
            name: "F2",
            gender: "FEMALE",
            sceneCount: 1,
            rank: 3,
          }),
        ],
        total: 2,
        offset: 0,
        limit: 40,
      },
    });
    const content = renderTree(React.createElement(PerformersView)).container;
    expect(content.textContent).toContain("F1");
    expect(content.textContent).toContain("F2");
    expect(content.textContent).toContain("#1");
    expect(content.textContent).toContain("#3");
  });
});
