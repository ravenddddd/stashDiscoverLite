// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { setPageActions } from "@/features/core/context";

import { OverviewView } from "@/features/overview/view";
import { seedPageDatasets, seedPageErrors } from "./helpers/page-store";

const ensureData = vi.fn();
const openPerformerFilter = vi.fn();
const openPerformer = vi.fn();
const actions = vi.hoisted(() => ({
  switchView: vi.fn(),
  setPerformerMode: vi.fn(),
  viewHref: vi.fn(
    (view: string, search = "") =>
      `http://stash.test/v/${view}${search ? `?${search}` : ""}`
  ),
}));

beforeEach(() => {
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  seedPageDatasets({});
  seedPageErrors({});
  setPageActions({
    switchView: actions.switchView,
    setPerformerMode: actions.setPerformerMode,
    viewHref: actions.viewHref,
    ensureData,
    openPerformerFilter,
    openPerformer,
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

  it("opens the performers list on the module's own mode", () => {
    const content = renderTree(React.createElement(OverviewView)).container;
    const section = content.querySelector('[data-mod="performer.recent"]');
    const link = section?.querySelector<HTMLAnchorElement>(".sdl-dp-sec-more");
    link?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true })
    );

    expect(actions.switchView).toHaveBeenCalledWith("performers");
    // The click must select the mode too; a plain view switch opens the one
    // shown last.
    expect(actions.setPerformerMode).toHaveBeenCalledWith("local");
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

describe("a failed performer module", () => {
  it("offers the retry the scene modules have", () => {
    seedPageErrors({ coStars: { message: "boom" } });
    const content = renderTree(React.createElement(OverviewView)).container;
    const section = content.querySelector('[data-mod="performer.costars"]');
    expect(section?.textContent).toContain("boom");

    section?.querySelector<HTMLButtonElement>("button")?.click();
    expect(ensureData).toHaveBeenCalledWith(["coStars"]);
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
    expect(content.querySelector(".LoadingIndicator")).not.toBeNull();
  });
});

describe("co-stars", () => {
  it("draws the rows the store aggregated", () => {
    // The aggregation (who co-stars with the followed performers across the
    // cached scenes) is `performers.list`'s; the module draws its rows.
    seedPageDatasets({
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
    });
    const content = renderTree(React.createElement(OverviewView)).container;
    const section = content.querySelector('[data-mod="performer.costars"]');
    expect(section).not.toBeNull();
    expect(section?.textContent).toContain("C1");
    expect(section?.textContent).toContain("2");
  });

  it("opens the panel with the library's portrait, not the source one", () => {
    // The card draws `libraryImage`; the panel it opens must start from the
    // same picture instead of flashing the source portrait.
    seedPageDatasets({
      coStars: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers: [
          {
            id: "co1",
            localId: "7",
            name: "C1",
            image: "source.jpg",
            libraryImage: "/performer/7/image?t=5",
            imageLocal: "",
            favorite: false,
            gender: "FEMALE",
            birthDate: null,
            country: null,
            sceneCount: 2,
            newest: "2026-01-02",
            state: null,
            inLibrary: true,
            coWith: [],
          },
        ],
        total: 1,
        offset: 0,
        limit: 60,
      },
    });
    const content = renderTree(React.createElement(OverviewView)).container;
    const link = content.querySelector(
      '[data-mod="performer.costars"] .performer-card a'
    ) as HTMLElement;
    link.click();
    expect(openPerformer).toHaveBeenCalledWith(
      expect.objectContaining({ image: "/performer/7/image?t=5" }),
      "costars"
    );
  });
});

describe("subscribed (recent)", () => {
  function localStars(performers: unknown[]): Record<string, unknown> {
    return {
      localStars: {
        source: { endpoint: "https://javstash.org/graphql" },
        performers,
        total: performers.length,
        offset: 0,
        limit: 60,
      },
    };
  }

  const row = {
    id: "p1",
    localId: "7",
    name: "A",
    image: "a.jpg",
    imageLocal: "",
    favorite: false,
    gender: "FEMALE",
    birthDate: "1990-01-01",
    country: "JP",
    sceneCount: 3,
    newest: "2026-01-02",
    state: "subscribed",
    inLibrary: true,
    rank: null,
    coWith: [],
  };

  it("draws the store's local list and opens the recent tab", () => {
    // The module is the performers page's first tab, not the browser's scene
    // groups: the rows come back aggregated by the store.
    seedPageDatasets(localStars([row]));
    const content = renderTree(React.createElement(OverviewView)).container;
    const section = content.querySelector('[data-mod="performer.recent"]');
    expect(section?.textContent).toContain("A");
    expect(section?.textContent).toContain("3 new");

    const link = section?.querySelector(".performer-card a") as HTMLElement;
    link.click();
    expect(openPerformerFilter).toHaveBeenCalledWith(
      expect.objectContaining({
        performer: expect.objectContaining({ stashId: "p1", localId: "7" }),
      }),
      "recent"
    );
  });

  it("draws the shared empty state when the window has no rows", () => {
    seedPageDatasets(localStars([]));
    const content = renderTree(React.createElement(OverviewView)).container;
    expect(content.textContent).toContain("Nothing here yet");
  });
});
