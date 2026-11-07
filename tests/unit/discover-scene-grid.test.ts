// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { pageState } from "@/discover/state";
import { setPageActions } from "@/discover/context";
import { SceneGrid } from "@/discover/render/scene-cards";

const repaint = vi.fn();
const openModal = vi.fn();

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
  installReactDom();
  (window as unknown as { SDR?: unknown }).SDR = { openModal };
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
    expect(card.querySelector(".sdr-overlay-days")?.textContent).toBe("in 3d");
    expect(card.querySelector(".sdr-overlay-preview")).toBeNull();
  });

  it("marks a scene that features a library performer", () => {
    const entry = item("a") as ReturnType<typeof item> & {
      hasLocalPerformer?: boolean;
    };
    entry.hasLocalPerformer = true;
    const grid = sceneGrid([entry], { inlib: true });
    const badge = grid.querySelector(".sdr-overlay-inlib") as HTMLElement;
    expect(badge.textContent).toBe("Known");
    expect(badge.title).toBe("Features a performer in your library");
  });
});
