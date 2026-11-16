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
import {
  buildCoStars,
  coStat,
  OverviewView,
} from "@/features/discover/views/overview";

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
  const latest = {
    source: { endpoint: "https://javstash.org/graphql" },
    linked: [{ stashId: "p1" }],
    actorsWithNew: [
      {
        performer: { stashId: "p1", name: "A" },
        items: [
          {
            scene: {
              performers: [
                { performer: { id: "p1", name: "A" } },
                {
                  performer: { id: "co1", name: "C1", images: [{ url: "c1" }] },
                },
              ],
            },
          },
          {
            scene: {
              performers: [
                { performer: { id: "co1", name: "C1" } },
                { performer: { id: "co2", name: "C2" } },
              ],
            },
          },
        ],
      },
    ],
  };

  it("derives the co-stars outside the library, by scene count", () => {
    pageState.d = { subscribed: latest };
    const coStars = buildCoStars();
    expect(coStars.map((c) => c.meta.stashId)).toEqual(["co1", "co2"]);
    expect(coStars[0]?.scenes).toBe(2);
    expect(coStars[0]?.meta.image).toBe("c1");
    expect(coStars[0]?.coWith?.[0]).toMatchObject({
      name: "A",
      n: 2,
      image: "",
    });
    // The partner links to its own page, as the scene card's popover does.
    expect(coStars[0]?.coWith?.[0]?.href).toContain("/performer/p1");
  });

  it("keeps library performers when the library switch is on", () => {
    pageState.d = { subscribed: latest };
    const all = buildCoStars({ includeLibrary: true });
    expect(all.map((c) => c.meta.stashId)).toContain("p1");
    expect(all.find((c) => c.meta.stashId === "p1")?.meta.inLibrary).toBe(true);
    expect(all.find((c) => c.meta.stashId === "co1")?.meta.inLibrary).toBe(
      false
    );
  });

  it("says who they appeared with in the modal's sentence", () => {
    // The card itself has no sentence any more: that fact moved to its hover
    // popover. The modal keeps the sentence — it has the width for it.
    expect(coStat({ coWith: [{ name: "A" }], scenes: 4 })).toBe(
      "with A · 4 scenes"
    );
    expect(coStat({ coWith: [], scenes: 4 })).toBe("in 4 scenes");
  });
});
