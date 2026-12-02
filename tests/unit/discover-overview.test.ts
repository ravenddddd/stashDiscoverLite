// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { setPageActions } from "@/features/discover/context";
import { pageState } from "@/features/discover/state";
import { OverviewView } from "@/features/discover/views/overview";

const render = vi.fn();
const actions = vi.hoisted(() => ({
  switchView: vi.fn(),
  viewHref: vi.fn(
    (view: string, search = "") =>
      `http://stash.test/v/${view}${search ? `?${search}` : ""}`
  ),
}));

beforeEach(() => {
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  pageState.d = {};
  pageState.err = {};
  setPageActions({
    render,
    switchView: actions.switchView,
    viewHref: actions.viewHref,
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

describe("the module headers", () => {
  it("links each one to its list with a real address", () => {
    const content = renderTree(React.createElement(OverviewView)).container;
    const links = [
      ...content.querySelectorAll<HTMLAnchorElement>(".sdl-dp-sec-more"),
    ];
    expect(links.length).toBeGreaterThan(2);
    for (const link of links) {
      expect(link.getAttribute("href")).toMatch(/^http:\/\/stash\.test\/v\//);
      // An address, not a button: no role override, and it is focusable as a
      // link.
      expect(link.getAttribute("role")).toBeNull();
    }
  });

  it("keeps a plain click in the page and lets a modified one go", () => {
    const content = renderTree(React.createElement(OverviewView)).container;
    const link = content.querySelector<HTMLAnchorElement>(".sdl-dp-sec-more");
    expect(link).not.toBeNull();

    const plain = new MouseEvent("click", { bubbles: true, cancelable: true });
    link?.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
    expect(actions.switchView).toHaveBeenCalled();

    actions.switchView.mockClear();
    const modified = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
    });
    link?.dispatchEvent(modified);
    expect(modified.defaultPrevented).toBe(false);
    expect(actions.switchView).not.toHaveBeenCalled();
  });
});

describe("renderOverview", () => {
  it("renders one section per module of the layout, in its order", () => {
    const content = renderTree(React.createElement(OverviewView)).container;
    const mods = [...content.querySelectorAll(".sdl-dp-sec")].map((section) =>
      section.getAttribute("data-mod")
    );
    expect(mods).toEqual([
      "scene.subscribed",
      "scene.latest",
      "scene.trending",
      "performer.recent",
      "performer.costars",
      "performer.trending",
    ]);
    expect(content.querySelector(".sdl-dp-state")).not.toBeNull();
  });
});

describe("co-stars", () => {
  it("draws the rows the store aggregated", () => {
    // The aggregation (who co-stars with the followed performers across the
    // cached scenes) is `performers.list`'s; the module draws its rows.
    pageState.d = {
      coStars: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [
          {
            id: "co1",
            localId: "",
            name: "C1",
            image: "c1",
            imageLocal: "",
            favorite: false,
            gender: "FEMALE",
            birthDate: null,
            country: null,
            sceneCount: 2,
            imageCount: 0,
            newest: "2026-01-02",
            state: null,
            inLibrary: false,
            coWith: [{ id: "p1", name: "A", count: 2 }],
          },
        ],
        total: 1,
        offset: 0,
        limit: 60,
      },
    };
    const content = renderTree(React.createElement(OverviewView)).container;
    const section = content.querySelector('[data-mod="performer.costars"]');
    expect(section).not.toBeNull();
    expect(section?.textContent).toContain("C1");
    expect(section?.textContent).toContain("2");
  });
});
