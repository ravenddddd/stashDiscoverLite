// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { pageState } from "@/discover/state";
import { setPageActions } from "@/discover/context";
import { disposeAllReact } from "@/discover/render/react-roots";
import { sceneGrid } from "@/discover/render/scene-grid";

const render = vi.fn();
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
  installReactDom();
  (window as unknown as { SDR?: unknown }).SDR = { openModal };
});

afterEach(() => {
  disposeAllReact();
});

describe("sceneGrid", () => {
  it("renders the native card and keeps the item marker for selection", () => {
    const grid = sceneGrid([item("a"), item("b")]);
    expect(grid.className).toBe("sdr-card-grid");
    expect(grid.children).toHaveLength(2);
    const card = grid.children[0] as HTMLElement;
    expect(card.classList.contains("sdr-scene-card")).toBe(true);
    expect(card.classList.contains("grid-card")).toBe(true);
    expect(card.querySelector(".video-section.thumbnail-section")).not.toBeNull();
    expect((card as HTMLElement & { __sdrItem?: unknown }).__sdrItem).toBeDefined();
  });

  it("shows the countdown in place of the preview pill", () => {
    const grid = sceneGrid(
      [item("a", { release_date: "2026-11-10" })],
      { days: true }
    );
    const card = grid.children[0] as HTMLElement;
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

  it("adds the unread border and clears it when the card opens", () => {
    const grid = sceneGrid([item("a")], { unread: true });
    const card = grid.children[0] as HTMLElement;
    expect(card.classList.contains("sdr-card-new")).toBe(true);
    card.querySelector("a")?.click();
    expect(openModal).toHaveBeenCalledTimes(1);
    expect(card.classList.contains("sdr-card-new")).toBe(false);
    // The overview only comes off; the follow view rebuilds its headers.
    expect(render).not.toHaveBeenCalled();
  });

  it("rebuilds the follow view, whose group header shows the count", () => {
    pageState.view = "follow";
    const grid = sceneGrid([item("a")], { unread: true });
    (grid.children[0] as HTMLElement).querySelector("a")?.click();
    expect(render).toHaveBeenCalledTimes(1);
  });

});
