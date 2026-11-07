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
  closePerfModal,
  openPerfModal,
  PerfFilterView,
  PerfModal,
  StudioFilterView,
  type PerfModalPayload,
} from "@/discover/views/perf-panel";

const render = vi.fn();
const switchView = vi.fn();
const callGQL = vi.fn();
let ignored = false;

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

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  installReactDom();
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  ignored = false;
  document.body.innerHTML = "";
  pageState.d = { latest };
  pageState.err = {};
  pageState.perfGroup = null;
  pageState.perfFrom = null;
  pageState.studioGroup = null;
  pageState.search = "";
  setPageActions({
    render,
    refresh: vi.fn(),
    switchView,
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerfModal: vi.fn(),
    ignoredPerformers: () => ({}),
    pollFollows: vi.fn(),
    layoutCards: vi.fn(),
    applyBadgePrefs: vi.fn(),
    isPerformerIgnored: () => ignored,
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
    boxPerfDetail: () => Promise.resolve({ gender: "FEMALE" }),
    callBoxSceneList: () =>
      Promise.resolve({ scenes: [{ id: "s9", release_date: "2026-01-01" }] }),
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
});

describe("renderPerfFilter", () => {
  it("asks to be opened from a card when there is no group", () => {
    const content = renderTree(React.createElement(PerfFilterView)).container;
    expect(content.textContent).toContain("Open from a performer card");
  });

  it("renders the head, the actions and the scenes", () => {
    pageState.perfGroup = performerGroup();
    pageState.perfFrom = "follow";
    const content = renderTree(React.createElement(PerfFilterView)).container;
    expect(content.querySelector(".sdr-dp-pfhead.has-back")).not.toBeNull();
    expect(content.querySelector(".sdr-dp-pfname")?.textContent).toBe("A");
    expect(content.textContent).toContain("1 new · newest 2026-01-02");
    expect(content.textContent).toContain("Follow");
    expect(content.textContent).toContain("Discover tab");
    expect(content.querySelectorAll(".scene-card")).toHaveLength(1);

    (content.querySelector(".sdr-dp-extbtn") as HTMLElement).click();
    expect(switchView).toHaveBeenCalledWith("follow");
  });

  it("offers a restore when the performer is ignored", () => {
    ignored = true;
    pageState.perfGroup = performerGroup();
    const content = renderTree(React.createElement(PerfFilterView)).container;
    expect(content.textContent).toContain("This performer is ignored");
    expect(content.querySelector(".sdr-dp-ignbox .sdr-dp-btn")).not.toBeNull();
  });
});

describe("renderStudioFilter", () => {
  it("asks to be opened from a studio card when there is no group", () => {
    const content = renderTree(React.createElement(StudioFilterView)).container;
    expect(content.textContent).toContain("Open from a studio card");
  });

  it("renders the studio head and its scenes", () => {
    pageState.d = {
      latest,
      studios: { source: { endpoint: "https://javstash.org/graphql" } },
    };
    pageState.studioGroup = {
      studio: { name: "DAHLIA", stashId: "st1", localId: "3" },
      newest: "2026-01-02",
      items: [
        {
          endpoint: "https://javstash.org/graphql",
          scene: { id: "s1", release_date: "2026-01-01" },
        },
      ],
    };
    const content = renderTree(React.createElement(StudioFilterView)).container;
    expect(content.querySelector(".sdr-dp-pfname")?.textContent).toBe("DAHLIA");
    expect(content.textContent).toContain("favorited");
    expect(content.textContent).toContain("Studio page");
    expect(content.querySelectorAll(".scene-card")).toHaveLength(1);
  });
});

describe("openPerfModal", () => {
  it("renders the head and the related scenes, and closes", async () => {
    await openPerfModal({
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
    const content = renderTree(
      React.createElement(PerfModal, {
        payload: pageState.perfModal as PerfModalPayload,
      })
    ).container;
    const overlay = content.querySelector(".sdr-dp-modal-overlay");
    expect(overlay).not.toBeNull();
    expect(overlay?.querySelector(".sdr-dp-pfname")?.textContent).toBe("A");
    expect(overlay?.textContent).toContain("Related scenes");
    expect(overlay?.querySelectorAll(".scene-card")).toHaveLength(1);

    await act(async () => {
      closePerfModal();
    });
    expect(pageState.perfModal).toBeNull();
  });
});
