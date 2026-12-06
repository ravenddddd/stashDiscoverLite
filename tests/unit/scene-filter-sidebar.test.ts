// @vitest-environment jsdom
/**
 * The filter pane opens closed on every mount.
 *
 * Stash's own sidebar remembers the reader's last choice in its interface
 * storage; the plugin's lists are opened to look at, not to filter, and a pane
 * that reopens on its own covers the grid. The toggle belongs to the mount:
 * a fresh mount starts closed, whatever an older build left in localStorage,
 * and nothing is written back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";
import {
  boundCount,
  clearMousetrap,
  installMousetrap,
  pressKey,
} from "./helpers/mousetrap";
import { useSceneFilter, type SceneFilterKit } from "@/features/filter";
import { filterFromPage } from "@/features/filter/host";

let latest: SceneFilterKit | null = null;

function kit(): SceneFilterKit | null {
  return latest;
}

function Probe(): null {
  latest = useSceneFilter({
    endpoint: "https://stashdb.org/graphql",
    filter: filterFromPage({}),
    total: 0,
    apply: vi.fn(),
  });
  return null;
}

beforeEach(() => {
  installMousetrap();
  clearMousetrap();
});

afterEach(() => {
  cleanup();
  latest = null;
  localStorage.clear();
});

describe("the scene filter's sidebar", () => {
  it("opens closed, ignoring what an older build stored", () => {
    localStorage.setItem("SDL:sidebarOpen", "1");
    localStorage.setItem("SDL:sidebarOpen:entity", "1");
    render(React.createElement(Probe));
    expect(kit()?.sidebarOpen).toBe(false);
  });

  it("keeps the reader's toggle for this mount", () => {
    render(React.createElement(Probe));
    act(() => kit()?.setSidebarOpen(true));
    expect(kit()?.sidebarOpen).toBe(true);
    act(() => kit()?.setSidebarOpen(false));
    expect(kit()?.sidebarOpen).toBe(false);
  });

  it("starts closed again on a fresh mount", () => {
    render(React.createElement(Probe));
    act(() => kit()?.setSidebarOpen(true));
    expect(kit()?.sidebarOpen).toBe(true);
    cleanup();
    latest = null;
    render(React.createElement(Probe));
    expect(kit()?.sidebarOpen).toBe(false);
  });

  it("does not write the toggle to storage", () => {
    render(React.createElement(Probe));
    act(() => kit()?.setSidebarOpen(true));
    expect(localStorage.length).toBe(0);
  });

  it("closes on Escape, as native's does", () => {
    render(React.createElement(Probe));
    act(() => kit()?.setSidebarOpen(true));
    expect(boundCount("esc")).toBe(1);
    act(() => pressKey("esc"));
    expect(kit()?.sidebarOpen).toBe(false);
  });
});
