// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/discover/context";
import { installReactDom } from "./helpers/react-dom";
import { pageState } from "@/discover/state";
import { openPerformer, PerfFilterView } from "@/discover/views/perf-panel";

const render = vi.fn();
const switchView = vi.fn();
const callGQL = vi.fn();
const catalogScenes = vi.fn();
const catalogPerformer = vi.fn();

vi.mock("@/api/catalog", () => ({
  catalogScenes: (...args: unknown[]) => catalogScenes(...args),
  catalogPerformer: (...args: unknown[]) => catalogPerformer(...args),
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
  document.body.innerHTML = "";
  pageState.d = { latest };
  pageState.err = {};
  pageState.perfGroup = null;
  pageState.perfFrom = null;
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
  catalogPerformer.mockResolvedValue({
    performer: {
      id: "p1",
      name: "A",
      image: "",
      gender: "FEMALE",
      birth_date: "",
      country: "",
      aliases: [],
    },
  });
});

describe("renderPerfFilter", () => {
  it("asks to be opened from a card when there is no group", () => {
    const content = renderTree(React.createElement(PerfFilterView)).container;
    expect(content.textContent).toContain("Open from a performer card");
  });

  it("renders the head, the actions and the scenes", () => {
    pageState.perfGroup = performerGroup();
    pageState.perfFrom = "performers";
    const content = renderTree(React.createElement(PerfFilterView)).container;
    expect(content.querySelector(".sdr-dp-pfhead.has-back")).not.toBeNull();
    expect(content.querySelector(".sdr-dp-pfname")?.textContent).toBe("A");
    expect(content.textContent).toContain("1 new · newest 2026-01-02");
    expect(content.textContent).toContain("Discover tab");
    expect(content.querySelectorAll(".scene-card")).toHaveLength(1);

    (content.querySelector(".sdr-dp-extbtn") as HTMLElement).click();
    expect(switchView).toHaveBeenCalledWith("performers");
  });

  it("lists the group's scenes even without a performer-ignore record", () => {
    pageState.perfGroup = performerGroup();
    const content = renderTree(React.createElement(PerfFilterView)).container;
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
});
