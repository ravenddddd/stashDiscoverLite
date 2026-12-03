// @vitest-environment jsdom
/**
 * The entity pages' list and the shell's page number.
 *
 * The list used to keep its own page in component state and write `?page=`
 * itself. The number is the shell's now (`pageState.page`, the same `?p=` the
 * injected tab and the scene-feed views use), so a rewrite of the address from
 * anywhere else in the page cannot drop it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import {
  cleanup,
  fireEvent,
  render as renderTree,
} from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/features/discover/context";
import { pageState } from "@/features/discover/state";
import { FilterScenes } from "@/features/discover/views/entity-scenes";
import { installReactDom } from "./helpers/react-dom";

const render = vi.fn();
const setPage = vi.fn();

function scene(id: number) {
  return {
    endpoint: "https://javstash.org/graphql",
    scene: {
      id: String(id),
      release_date: `2026-01-${String((id % 28) + 1).padStart(2, "0")}`,
      title: `S ${id}`,
    },
  };
}

function items(count: number, from = 1) {
  return Array.from({ length: count }, (_, index) => scene(from + index));
}

/** One read page: the rows it carries and the count of the whole list. */
function pageOf(rows: ReturnType<typeof items>, count = rows.length) {
  return {
    items: rows,
    count,
    total: count,
    stored: count,
    pages: 0,
    complete: true,
    rows: count,
    releasedTotal: null,
    refreshed: false,
    ended: false,
    fetchedAt: 0,
    owned: null,
  };
}

function list(page: ReturnType<typeof pageOf>, onPage = vi.fn()): unknown {
  return React.createElement(FilterScenes, {
    page,
    onPage,
    releasedOnly: true,
    onReleasedOnly: vi.fn(),
    sceneState: "normal",
    onSceneState: vi.fn(),
  });
}

afterEach(() => {
  cleanup();
  setLocale("");
});

beforeEach(() => {
  installReactDom();
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  pageState.page = 1;
  pageState.search = "";
  setPageActions({
    render,
    switchView: vi.fn(),
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerformer: vi.fn(),
    toast: vi.fn(),
    callGQL: vi.fn(),
    setPage,
  });
});

describe("the entity pages' list", () => {
  it("draws the page the read answered", () => {
    // The store answers one page at a time; the list draws exactly those rows
    // and takes the index from the read's count.
    pageState.page = 2;
    const content = renderTree(list(pageOf(items(5, 41), 45))).container;

    expect(content.querySelector(".paginationIndex")?.textContent).toContain(
      "41-45 of 45"
    );
    expect(content.querySelectorAll(".scene-card")).toHaveLength(5);
  });

  it("asks the panel to read the next page, instead of writing the address", () => {
    const onPage = vi.fn();
    const content = renderTree(list(pageOf(items(40), 80), onPage)).container;
    const next = [...content.querySelectorAll(".sdl-pager button")].find(
      (button) => button.textContent === ">"
    );
    expect(next).toBeDefined();
    if (next) fireEvent.click(next);

    expect(onPage).toHaveBeenCalledWith(2);
    // The list does not touch the address; the panel owns that write.
    expect(window.location.search).toBe("");
  });

  it("states that its rows come from the catalog, not a source", () => {
    // The entity pages read the stored catalog (`useEntityWorks`), so the
    // cache switch is on and disabled rather than offering a live read.
    const content = renderTree(list(pageOf(items(3)))).container;
    const toggle = content.querySelector(
      ".sdl-cache-toggle"
    ) as HTMLButtonElement | null;
    expect(toggle).not.toBeNull();
    expect(toggle?.disabled).toBe(true);
    expect(toggle?.className).toContain("btn-primary");
    expect(toggle?.getAttribute("aria-pressed")).toBe("true");
  });

  it("drops a page past the end from the address", () => {
    // A stale link (or a filter that shrank the list) cannot leave the page
    // number saying something the list has no rows for.
    pageState.page = 9;
    renderTree(list(pageOf(items(45), 45)));

    expect(setPage).toHaveBeenCalledWith(2);
  });
});
