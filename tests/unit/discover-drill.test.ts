// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/features/discover/context";
import { installReactDom } from "./helpers/react-dom";
import { dpSetPrefs, pageState } from "@/features/discover/state";
import { DrillView, streamNoteText } from "@/features/discover/views/drill";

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
  // The empty state's action is a native Button; jsdom has no Bootstrap.
  (window as unknown as { PluginApi?: Record<string, unknown> }).PluginApi = {
    React,
    libraries: {
      Bootstrap: {
        Button: (props: Record<string, unknown>) =>
          React.createElement("button", { type: "button" }, props.children),
        Card: (props: Record<string, unknown>) =>
          React.createElement(
            "div",
            {
              className: ["card", props.className].filter(Boolean).join(" "),
            },
            props.children
          ),
        Form: {
          Control: (props: Record<string, unknown>) =>
            React.createElement("input", props),
        },
        Spinner: () =>
          React.createElement("span", { className: "spinner-border" }),
        Alert: Object.assign(
          (props: Record<string, unknown>) =>
            React.createElement("div", null, props.children),
          {
            Heading: (props: Record<string, unknown>) =>
              React.createElement("div", null, props.children),
          }
        ),
      },
    },
  };
  installReactDom();
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  pageState.d = {};
  pageState.err = {};
  pageState.loading = {};
  pageState.search = "";
  pageState.page = 1;
  pageState.sort = "";
  pageState.ceilings = {};
  setPageActions({
    render,
    refresh: vi.fn(),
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
});

describe("the drill view", () => {
  it("shows the loading panel without its dataset", () => {
    const content = renderTree(
      React.createElement(DrillView, { view: "latest" })
    ).container;
    expect(content.querySelector(".sdr-dp-state")).not.toBeNull();
  });

  it("pages the list", () => {
    dpSetPrefs({ perPage: 2 });
    pageState.d = { latest: { latest: [scene(1), scene(2), scene(3)] } };
    const content = renderTree(
      React.createElement(DrillView, { view: "latest" })
    ).container;
    expect(content.querySelectorAll(".scene-card")).toHaveLength(2);
    expect(content.querySelector(".sdr-tab-footer .sdr-pager")).not.toBeNull();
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

  it("draws the window a streamed read answered, uncut", () => {
    // The read is keyed by the page, so its rows are exactly one page's worth:
    // slicing them again by the page size would drop half of them.
    dpSetPrefs({ perPage: 1 });
    pageState.d = {
      newest: {
        items: [scene(1), scene(2)],
        offset: 0,
        limit: 1,
        count: 90,
        total: 90,
        stored: 100,
      },
    };
    const content = renderTree(
      React.createElement(DrillView, { view: "newest" })
    ).container;
    expect(content.querySelectorAll(".scene-card")).toHaveLength(2);
  });

  it("takes the pager's extent from the server, not from the rows in hand", () => {
    dpSetPrefs({ perPage: 40 });
    pageState.d = {
      newest: {
        items: [scene(1)],
        offset: 0,
        limit: 40,
        count: 90,
        total: 90,
        stored: 100,
      },
    };
    const paged = renderTree(
      React.createElement(DrillView, { view: "newest" })
    ).container;
    expect(paged.querySelector(".sdr-tab-footer .sdr-pager")).not.toBeNull();

    // A source that has been walked to its end keeps one page, however few
    // rows it turned out to have.
    pageState.d = {
      newest: {
        items: [scene(1)],
        offset: 0,
        limit: 40,
        count: 1,
        total: 1,
        stored: 100,
        complete: true,
      },
    };
    const single = renderTree(
      React.createElement(DrillView, { view: "newest" })
    ).container;
    expect(single.querySelector(".sdr-tab-footer .sdr-pager")).toBeNull();
  });

  it("stops offering a page the store had nothing for", () => {
    dpSetPrefs({ perPage: 40 });
    pageState.ceilings = { newest: 40 };
    pageState.d = {
      newest: {
        items: [scene(1)],
        offset: 0,
        limit: 40,
        count: 40,
        total: 90,
        stored: 100,
      },
    };
    const content = renderTree(
      React.createElement(DrillView, { view: "newest" })
    ).container;
    // Without the ceiling the count would offer a second page; the store has
    // already answered that window with nothing.
    expect(content.querySelector(".sdr-tab-footer .sdr-pager")).toBeNull();
  });

  it("keeps a decision view to the rows the store holds", () => {
    // Three wanted scenes: a page turn has nothing more to find, so the
    // index counts three and no pager is drawn.
    dpSetPrefs({ perPage: 40 });
    pageState.d = {
      newest: {
        items: [scene(1), scene(2), scene(3)],
        offset: 0,
        limit: 40,
        count: 3,
        total: 5000,
        stored: 100,
        exhaustive: true,
      },
    };
    const content = renderTree(
      React.createElement(DrillView, { view: "newest" })
    ).container;
    expect(content.querySelectorAll(".scene-card")).toHaveLength(3);
    expect(content.querySelector(".sdr-tab-footer .sdr-pager")).toBeNull();
  });

  it("says what the list answers and when its head was refreshed", () => {
    const extent = {
      total: 2000,
      jumpPages: 3,
      cached: 90,
    };
    expect(
      streamNoteText({ confirmedAt: Date.now() - 2 * 3_600_000 }, extent)
    ).toBe("90 fetched · refreshed 2 h ago");
    // Nothing confirmed yet is said, rather than a fake age.
    expect(streamNoteText({ confirmedAt: 0 }, extent)).toBe(
      "90 fetched · not refreshed yet"
    );
    // A list that is not windowed (Subscribed) carries no note.
    expect(streamNoteText({ confirmedAt: Date.now() }, null)).toBe("");
  });

  it("swaps the grid for Stash's loading panel while a page is read", () => {
    // A page turn is a query: the entity tab swaps its grid for the loading
    // panel and hides the index, and so does this list.
    dpSetPrefs({ perPage: 40 });
    pageState.d = {
      newest: {
        items: [scene(1)],
        offset: 0,
        limit: 40,
        count: 1,
        total: 5000,
        stored: 100,
      },
    };
    pageState.loading = { newest: true };
    const content = renderTree(
      React.createElement(DrillView, { view: "newest" })
    ).container;
    expect(content.querySelector(".LoadingIndicator")).not.toBeNull();
    expect(content.querySelectorAll(".scene-card")).toHaveLength(0);
    expect(content.querySelector(".paginationIndex")).toBeNull();
  });

  it("draws no pager for a decision view with nothing in it", () => {
    // Two hundred rows are stored and none of them is hidden: an empty list,
    // not "1-40 of 200".
    dpSetPrefs({ perPage: 40 });
    pageState.d = {
      newest: {
        items: [],
        offset: 0,
        limit: 40,
        count: 0,
        total: 5000,
        stored: 200,
        exhaustive: true,
      },
    };
    const content = renderTree(
      React.createElement(DrillView, { view: "newest" })
    ).container;
    expect(content.textContent).toContain("Nothing here yet");
    expect(content.querySelector(".sdr-tab-footer .sdr-pager")).toBeNull();
  });
});
