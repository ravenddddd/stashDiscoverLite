// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { pageState } from "@/features/discover/state";
import { setPageActions } from "@/features/discover/context";
import { SceneGrid } from "@/features/discover/render/scene-cards";

const repaint = vi.fn();

function item(id: string, overrides: Record<string, unknown> = {}) {
  return {
    endpoint: "https://javstash.org/graphql",
    scene: {
      id,
      title: `T ${id}`,
      code: id.toUpperCase(),
      release_date: "2020-01-01",
      images: [{ url: "a.jpg" }],
      ...overrides,
    },
    images: [{ url: "a.jpg" }],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setLocale("");
  pageState.view = "overview";
  pageState.d = {};
  setPageActions({
    render: repaint,
    switchView: vi.fn(),
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerformer: vi.fn(),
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

function sceneGrid(
  items: Array<ReturnType<typeof item>>,
  options: Record<string, unknown> = {}
): HTMLElement {
  return render(React.createElement(SceneGrid, { items, options })).container;
}

describe("sceneGrid", () => {
  it("renders the native card and keeps the item marker for selection", () => {
    const grid = sceneGrid([item("a"), item("b")]);
    expect((grid.firstElementChild as HTMLElement).className).toBe(
      "sdr-card-grid"
    );
    expect(grid.querySelectorAll(".sdr-scene-card")).toHaveLength(2);
    const card = grid.querySelectorAll(".sdr-scene-card")[0] as HTMLElement;
    expect(card.classList.contains("sdr-scene-card")).toBe(true);
    expect(card.classList.contains("grid-card")).toBe(true);
    expect(
      card.querySelector(".video-section.thumbnail-section")
    ).not.toBeNull();
    expect(
      (card as HTMLElement & { __sdrItem?: unknown }).__sdrItem
    ).toBeDefined();
  });

  it("shows the countdown in place of the preview pill", () => {
    // Relative to today: a fixed date turns this test into a calendar.
    const release = new Date();
    release.setDate(release.getDate() + 3);
    const pad = (value: number) => String(value).padStart(2, "0");
    const date = [
      release.getFullYear(),
      pad(release.getMonth() + 1),
      pad(release.getDate()),
    ].join("-");
    const grid = sceneGrid([item("a", { release_date: date })], {
      days: true,
    });
    const card = grid.querySelectorAll(".sdr-scene-card")[0] as HTMLElement;
    // Both marks are one ribbon now: the countdown takes the preview's place,
    // in the shape Stash draws its rating banner with.
    const ribbon = card.querySelector(".rating-banner.sdr-card-ribbon-preview");
    expect(ribbon?.textContent).toBe("in 3d");
    expect(card.querySelector(".sdr-overlay-preview")).toBeNull();
  });

  it("puts a calendar in the popover row for a preview", () => {
    const release = new Date();
    release.setDate(release.getDate() + 3);
    const pad = (value: number) => String(value).padStart(2, "0");
    const date = [
      release.getFullYear(),
      pad(release.getMonth() + 1),
      pad(release.getDate()),
    ].join("-");
    const grid = sceneGrid([item("a", { release_date: date })], {
      days: true,
    });
    const card = grid.querySelectorAll(".sdr-scene-card")[0] as HTMLElement;
    // The scene has no tags or performers; the mark still gets a row. It is
    // drawn in the decision marks' own shape.
    const mark = card.querySelector(".sdr-card-decision button") as HTMLElement;
    expect(mark?.getAttribute("aria-label")).toBe("in 3d");
    expect(mark?.className).toContain("btn-primary");
  });
});
