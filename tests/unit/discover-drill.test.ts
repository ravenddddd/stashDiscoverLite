// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/discover/context";
import { installReactDom } from "./helpers/react-dom";
import { dpSetPrefs, pageState } from "@/discover/state";
import { DRILL, DrillView, latestSub } from "@/discover/views/drill";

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

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  installReactDom();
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
    localDateStr: () => "2026-11-07",
    cacheImage: () => undefined,
  };
});

describe("the drill view", () => {
  it("shows the loading panel without its dataset", () => {
    const content = renderTree(
      React.createElement(DrillView, { view: "latest" })
    ).container;
    expect(content.querySelector(".sdr-dp-loading-dots")).not.toBeNull();
  });

  it("offers the two sub-tabs on latest and remembers the choice", () => {
    pageState.d = { latest: { latest: [scene(1)], preview: [scene(2)] } };
    const content = renderTree(
      React.createElement(DrillView, { view: "latest" })
    ).container;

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
    const content = renderTree(
      React.createElement(DrillView, { view: "latest" })
    ).container;
    expect(DRILL.preview?.days).toBe(true);
    expect(content.querySelector(".sdr-overlay-days")).not.toBeNull();
  });

  it("pages the list", () => {
    dpSetPrefs({ perPage: 2 });
    pageState.d = { latest: { latest: [scene(1), scene(2), scene(3)] } };
    const content = renderTree(
      React.createElement(DrillView, { view: "latest" })
    ).container;
    expect(content.querySelectorAll(".scene-card")).toHaveLength(2);
    expect(
      content.querySelector(".pagination-footer-container")
    ).not.toBeNull();
  });

  it("reports an empty search, and an empty window differently", () => {
    pageState.d = { latest: { latest: [scene(1)] } };
    pageState.search = "nothing-matches";
    const searched = renderTree(
      React.createElement(DrillView, { view: "latest" })
    ).container;
    expect(searched.textContent).toContain("No matching scenes");

    pageState.search = "";
    pageState.d = { latest: { latest: [] } };
    const empty = renderTree(
      React.createElement(DrillView, { view: "latest" })
    ).container;
    expect(empty.textContent).toContain("Nothing here yet");
  });

  it("points at Stash when no studio is favourited", () => {
    pageState.d = { studios: { items: [], studioCount: 0 } };
    const content = renderTree(
      React.createElement(DrillView, { view: "studios" })
    ).container;
    expect(content.textContent).toContain("No favorited studios yet");
    expect(content.querySelector(".btn.btn-primary")).not.toBeNull();
  });

  it("renders the studio chips", () => {
    pageState.d = {
      studios: {
        items: [scene(1)],
        studioCount: 1,
        groups: [{ studio: { name: "DAHLIA" }, items: [scene(1)] }],
      },
    };
    const content = renderTree(
      React.createElement(DrillView, { view: "studios" })
    ).container;
    expect(content.querySelector(".sdr-dp-grpchip")?.textContent).toBe(
      "DAHLIA · 1"
    );
  });
});
