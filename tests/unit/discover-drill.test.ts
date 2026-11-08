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
import { DrillView } from "@/discover/views/drill";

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
    openPerformer: vi.fn(),
    ignoredPerformers: () => ({}),
    layoutCards: vi.fn(),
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
    expect(content.querySelector(".sdr-dp-state")).not.toBeNull();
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
});
