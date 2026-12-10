// @vitest-environment jsdom
/**
 * The Discover page's card: the shared native card with the page's own click
 * and its item marker. The grid around it is the shared one now, so what is
 * left to pin here is the card itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { pageState } from "@/features/core/state";
import { setPageActions } from "@/features/core/context";
import { DiscoverSceneCard } from "@/features/scene-card";

const openSceneDialog = vi.hoisted(() => vi.fn());
vi.mock("@/features/dialog/controller", () => ({
  openSceneDialog: (...args: unknown[]) => openSceneDialog(...args),
}));

const repaint = vi.fn();

function item(
  id: string,
  overrides: Record<string, unknown> = {},
  state?: string
) {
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
    state,
  };
}

function futureDate(days: number): string {
  const release = new Date();
  release.setDate(release.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, "0");
  return [
    release.getFullYear(),
    pad(release.getMonth() + 1),
    pad(release.getDate()),
  ].join("-");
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
    openPerformerFilter: vi.fn(),
    openPerformer: vi.fn(),
    toast: vi.fn(),
    callGQL: vi.fn(),
  });
  installReactDom();
});

afterEach(() => {
  cleanup();
});

function card(itemValue: ReturnType<typeof item>): HTMLElement {
  return render(React.createElement(DiscoverSceneCard, { item: itemValue }))
    .container;
}

describe("DiscoverSceneCard", () => {
  it("renders the native card", () => {
    const grid = card(item("a"));
    const element = grid.querySelector(".sdl-scene-card") as HTMLElement;
    expect(element).not.toBeNull();
    expect(element.classList.contains("grid-card")).toBe(true);
    expect(
      element.querySelector(".video-section.thumbnail-section")
    ).not.toBeNull();
  });

  it("marks an in-library scene with the box, not a decision", () => {
    const grid = card(item("a", {}, "owned"));
    const element = grid.querySelector(".sdl-scene-card") as HTMLElement;
    const mark = element.querySelector(
      ".sdl-card-decision button"
    ) as HTMLElement;
    expect(mark?.getAttribute("aria-label")).toBe("In library");
  });

  it("opens the dialog as the page's own, with the row itself", () => {
    const value = item("a");
    const grid = card(value);
    const link = grid.querySelector(".sdl-scene-card a") as HTMLElement;
    fireEvent.click(link);
    expect(openSceneDialog).toHaveBeenCalledTimes(1);
    // The same object: the list registry matches rows by identity, and a
    // copy would leave the dialog with an empty stepping range.
    expect(openSceneDialog.mock.calls[0]?.[0]).toBe(value);
    expect(openSceneDialog.mock.calls[0]?.[1]).toEqual({ fromPage: true });
  });

  it("marks an unreleased scene with the unreleased ribbon", () => {
    const grid = card(item("a", { release_date: futureDate(3) }));
    const element = grid.querySelector(".sdl-scene-card") as HTMLElement;
    // The countdown is gone: the mark is the unreleased ribbon, the same one
    // the performer tab draws.
    const ribbon = element.querySelector(
      '.rating-banner[data-sdl-ribbon="preview"]'
    );
    expect(ribbon?.textContent).toBe("Unreleased");
    expect(element.querySelector(".sdl-overlay-preview")).toBeNull();
    // The calendar mark in the popover row is labelled with the same word.
    const mark = element.querySelector(
      ".sdl-card-decision button"
    ) as HTMLElement;
    expect(mark?.getAttribute("aria-label")).toBe("Unreleased");
  });
});
