// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/discover/context";
import { installReactDom } from "./helpers/react-dom";
import { pageState } from "@/discover/state";
import {
  openPerformer,
  openPerfFilter,
  PerfFilterView,
} from "@/discover/views/perf-panel";

const render = vi.fn();
const switchView = vi.fn();
const callGQL = vi.fn();
const catalogScenes = vi.fn();
const boxPerformerProfile = vi.fn();
const settingsState = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
}));

vi.mock("@/api/catalog", () => ({
  catalogScenes: (...args: unknown[]) => catalogScenes(...args),
  boxPerformerProfile: (...args: unknown[]) => boxPerformerProfile(...args),
}));

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () => Promise.resolve(settingsState.value),
  writePluginSetting: () => Promise.resolve(),
  settingFlag: (value: unknown, fallback = false) => {
    if (typeof value === "boolean") return value;
    if (value === undefined || value === null || value === "") return fallback;
    const text = String(value).trim().toLowerCase();
    return text === "true" || text === "1";
  },
}));

function performerGroup() {
  return {
    performer: { stashId: "p1", name: "A", image: "a.jpg", localId: "7" },
    newest: "2026-01-02",
    items: [
      {
        endpoint: "https://javstash.org/graphql",
        scene: { id: "s1", release_date: "2026-01-01", title: "S1" },
      },
    ],
  };
}

const latest = {
  source: { endpoint: "https://javstash.org/graphql", apiKey: "k" },
};

const filmScene = {
  id: "s9",
  code: "",
  title: "S9",
  release_date: "2026-01-01",
  duration: 0,
  studio: null,
  details: "",
  images: [],
  tags: [],
  performers: [],
  cover_local: "",
  shots_status: "",
};

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  installReactDom();
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  settingsState.value = {};
  document.body.innerHTML = "";
  pageState.d = { latest };
  pageState.err = {};
  pageState.perfGroup = null;
  pageState.perfFrom = null;
  pageState.perfTab = null;
  pageState.search = "";
  setPageActions({
    render,
    refresh: vi.fn(),
    switchView,
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerformer: vi.fn(),
    ignoredPerformers: () => ({}),
    layoutCards: vi.fn(),
    restoreIgnore: () => true,
    toast: vi.fn(),
    callGQL,
  });
  (window as unknown as { SDR?: unknown }).SDR = {
    localDateStr: () => "2026-11-07",
    cacheImage: (img: HTMLImageElement, url: string) => {
      img.src = url;
    },
    bindOverlayClose: () => undefined,
    guardScrollChain: () => undefined,
    modalBack: { hold: () => 1, release: () => undefined },
    brandNameForEndpoint: () => "JavStash",
    boxWebBase: () => "https://javstash.org",
    layoutCardGrid: () => undefined,
    banButton: () => document.createElement("button"),
    dpIgnore: {
      ignorePerformer: () => ({ ok: true, key: "k" }),
      remove: () => ({ ok: true }),
    },
    toast: () => undefined,
  };
  callGQL.mockResolvedValue({ findPerformer: { gender: "FEMALE" } });
  catalogScenes.mockResolvedValue({
    count: 1,
    scenes: [
      {
        ...filmScene,
        endpoint: "https://javstash.org/graphql",
        key: "https://javstash.org/graphql:s9",
        state: "none",
      },
    ],
  });
  boxPerformerProfile.mockResolvedValue({
    id: "p1",
    name: "A",
    image: "",
    gender: "FEMALE",
    birth_date: "",
    country: "",
    aliases: [],
  });
});

describe("renderPerfFilter", () => {
  it("asks to be opened from a card when there is no group", () => {
    const content = renderTree(React.createElement(PerfFilterView)).container;
    expect(content.textContent).toContain("Open from a performer card");
  });

  it("renders Stash's detail header and the scenes", async () => {
    pageState.perfGroup = performerGroup();
    pageState.perfFrom = "performers";
    let content: HTMLElement | null = null;
    // The page waits for the local profile, as Stash's performer loader does.
    await act(async () => {
      content = renderTree(React.createElement(PerfFilterView)).container;
      // The works read waits for the settings read (the includeUpcoming
      // switch) before it starts: two microtask rounds.
      await Promise.resolve();
      await Promise.resolve();
    });
    content = content as unknown as HTMLElement;
    expect(content.querySelector(".detail-header")).not.toBeNull();
    expect(content.querySelector(".performer-name")?.textContent).toBe("A");
    expect(
      content.querySelector(".detail-body .performer-tabs")
    ).not.toBeNull();
    expect(content.querySelectorAll(".scene-card")).toHaveLength(1);
    // Discover is "missing only", and unreleased rows follow the setting.
    expect(catalogScenes).toHaveBeenCalledWith(
      expect.objectContaining({ missingOnly: true, releasedOnly: true })
    );
  });

  it("includes unreleased works when the setting asks", async () => {
    settingsState.value = { includeUpcoming: true };
    pageState.perfGroup = performerGroup();
    pageState.perfFrom = "performers";
    await act(async () => {
      renderTree(React.createElement(PerfFilterView));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(catalogScenes).toHaveBeenCalledWith(
      expect.objectContaining({ missingOnly: true, releasedOnly: false })
    );
  });

  it("paints the header with a spinner while the profile loads", () => {
    boxPerformerProfile.mockReturnValue(new Promise(() => undefined));
    pageState.perfGroup = {
      // A direct link has no card to carry the portrait.
      performer: { stashId: "p9", name: "B", localId: null },
      newest: "",
      items: [],
    };
    const content = renderTree(React.createElement(PerfFilterView)).container;
    expect(content.querySelector(".detail-header")).not.toBeNull();
    expect(content.querySelector(".performer-name")?.textContent).toBe("B");
    expect(content.querySelector(".LoadingIndicator")).not.toBeNull();
    // The Stash ID appears with the profile, not before it.
    expect(content.querySelector(".stash-id-pill")).toBeNull();
  });

  it("shows the source profile for a performer who is not in the library", async () => {
    boxPerformerProfile.mockResolvedValue({
      id: "p9",
      name: "B",
      image: "b.jpg",
      gender: "FEMALE",
      birth_date: "1995-02-03",
      country: "JP",
      aliases: ["Bee"],
      ethnicity: "Asian",
      height: 156,
      band_size: 86,
      cup_size: "D",
      waist_size: 58,
      hip_size: 85,
    });
    pageState.perfGroup = {
      // A direct link has no card to carry the portrait.
      performer: { stashId: "p9", name: "B", localId: null },
      newest: "",
      items: [],
    };
    let content: HTMLElement | null = null;
    await act(async () => {
      content = renderTree(React.createElement(PerfFilterView)).container;
      await Promise.resolve();
    });
    content = content as unknown as HTMLElement;
    expect(boxPerformerProfile).toHaveBeenCalledWith(
      "https://javstash.org/graphql",
      "p9"
    );
    expect(content.querySelector("img.performer")?.getAttribute("src")).toBe(
      "b.jpg"
    );
    expect(content.querySelector(".detail-item.gender")).not.toBeNull();
    expect(content.querySelector(".detail-item.country")).not.toBeNull();
    expect(content.querySelector(".alias-head")?.textContent).toBe("Bee");
    expect(
      content.querySelector(".detail-item.measurements .detail-item-value")
        ?.textContent
    ).toBe("86D-58-85");
  });

  it("lists the group's scenes even without a performer-ignore record", async () => {
    pageState.perfGroup = performerGroup();
    let content: HTMLElement | null = null;
    await act(async () => {
      content = renderTree(React.createElement(PerfFilterView)).container;
      await Promise.resolve();
    });
    content = content as unknown as HTMLElement;
    expect(content.textContent).not.toContain("This performer is ignored");
  });
});

describe("openPerformer", () => {
  it("turns a card into the performer's page", () => {
    openPerformer({
      src: "co",
      stashId: "p1",
      name: "A",
      items: [
        {
          endpoint: "https://javstash.org/graphql",
          scene: { id: "s1", release_date: "2026-01-01" },
        },
      ],
    });
    expect(pageState.perfGroup).toMatchObject({
      performer: { stashId: "p1", name: "A" },
      items: [{ scene: { id: "s1" } }],
    });
    expect(switchView).toHaveBeenCalledWith("perfFilter");
  });

  it("opens on the full list: a co-star card says nothing about new releases", () => {
    openPerformer({ src: "hot", stashId: "p1", name: "A" });
    expect(pageState.perfTab).toBeNull();
  });
});

describe("the performer page's tabs", () => {
  it("lands on the recent tab for a card that counted new releases", () => {
    openPerfFilter(performerGroup());
    expect(pageState.perfTab).toBe("recent");
  });

  it("keeps the subscription window's works on the recent tab", async () => {
    pageState.perfTab = "recent";
    pageState.perfGroup = performerGroup();
    pageState.d = { latest: { ...latest, since: "2026-01-02" } };
    catalogScenes.mockResolvedValue({
      count: 2,
      scenes: [
        {
          ...filmScene,
          id: "s1",
          title: "OLD",
          release_date: "2026-01-01",
          endpoint: "https://javstash.org/graphql",
          key: "https://javstash.org/graphql:s1",
          state: "none",
        },
        {
          ...filmScene,
          id: "s2",
          title: "NEW",
          release_date: "2026-01-05",
          endpoint: "https://javstash.org/graphql",
          key: "https://javstash.org/graphql:s2",
          state: "none",
        },
      ],
    });
    let content: HTMLElement | null = null;
    await act(async () => {
      content = renderTree(React.createElement(PerfFilterView)).container;
      await Promise.resolve();
      await Promise.resolve();
    });
    content = content as unknown as HTMLElement;
    // Only the scene inside the window; the older one is on the scenes tab.
    expect(content.querySelectorAll(".scene-card")).toHaveLength(1);
    expect(content.textContent).toContain("NEW");
    expect(content.textContent).not.toContain("OLD");
  });
});
