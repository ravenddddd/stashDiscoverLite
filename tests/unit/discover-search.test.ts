// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import {
  cleanup,
  fireEvent,
  render as renderTree,
} from "@testing-library/react";
import { defaultSortFor, sortAllowed, sortOptions } from "@/config/sort";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/features/discover/context";
import { viewDataKeys } from "@/features/discover/page-data";
import { pageState, setPageSize } from "@/features/discover/state";
import { sortItems } from "@/lib/sort-items";
import { SceneFeedView } from "@/features/scenes/view";
import { FilteredToolbar } from "@/ui/scene-list/toolbar";
import { installReactDom } from "./helpers/react-dom";

const submitSearch = vi.fn();
const loadDataset = vi.fn(() => Promise.resolve());
const setPage = vi.fn();
const setSort = vi.fn();

function item(id: number, extra: Record<string, unknown> = {}) {
  return {
    endpoint: "https://javstash.org/graphql",
    scene: {
      id: String(id),
      title: `S ${id}`,
      code: `C-${id}`,
      release_date: "2020-01-01",
    },
    state: "none",
    ...extra,
  };
}

function cards(container: HTMLElement): number {
  return container.querySelectorAll(".scene-card").length;
}

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  installReactDom();
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  pageState.d = {};
  pageState.err = {};
  pageState.loading = {};
  pageState.search = "";
  pageState.searchRun = 0;
  pageState.page = 1;
  pageState.sortKey = "relevance";
  pageState.sortDir = "desc";
  pageState.sortSeed = 0;
  pageState.criteria = [];
  setPageActions({
    render: vi.fn(),
    switchView: vi.fn(),
    ensureData: vi.fn(),
    loadDataset,
    setPage,
    setSort,
    submitSearch,
    ensureViewData: vi.fn(),
    openPerformerFilter: vi.fn(),
    openPerformer: vi.fn(),
    toast: vi.fn(),
    callGQL: vi.fn(),
  });
});

describe("the search mode's shape", () => {
  it("asks for no dataset when the mode opens", () => {
    expect(viewDataKeys("search")).toEqual([]);
  });

  it("opens in the source's relevance order, and only it offers that key", () => {
    expect(defaultSortFor("search").key).toBe("relevance");
    expect(sortAllowed("search", "relevance")).toBe(true);
    expect(sortAllowed("latest", "relevance")).toBe(false);
    expect(sortOptions("search")[0]?.value).toBe("relevance");
    expect(
      sortOptions("latest").some((option) => option.value === "relevance")
    ).toBe(false);
  });

  it("routes a relevance sort to the order the rows arrived in", () => {
    const rows = [item(3), item(1), item(2)];
    const sorted = sortItems(rows, { key: "relevance", dir: "desc" });
    expect(sorted.map((row) => row.scene.id)).toEqual(["3", "1", "2"]);
  });
});

describe("the search view", () => {
  it("draws its prompt and asks the source nothing until a term is submitted", () => {
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    ).container;
    expect(content.querySelector(".sdl-dp-state")?.textContent).toContain(
      "press Enter"
    );
    expect(loadDataset).not.toHaveBeenCalled();
  });

  it("reads the term an address names, freshly", () => {
    pageState.search = "SSIS-123";
    renderTree(React.createElement(SceneFeedView, { view: "search" }));
    expect(loadDataset).toHaveBeenCalledTimes(1);
    // A cached answer belongs to the previous term or source; the ask reads.
    expect(loadDataset).toHaveBeenCalledWith("search", true);
  });

  it("moves a page past the end through the address", () => {
    setPageSize(10);
    pageState.search = "x";
    pageState.page = 3;
    pageState.d = {
      search: {
        items: [item(1), item(2)],
        total: 2,
        source: { endpoint: "https://javstash.org/graphql" },
      },
    };

    renderTree(React.createElement(SceneFeedView, { view: "search" }));

    expect(setPage).toHaveBeenCalledWith(1);
  });

  it("re-reads when a term is submitted over a cached answer", () => {
    pageState.search = "SSIS-123";
    pageState.d = {
      search: {
        items: [],
        total: 0,
        source: { endpoint: "https://javstash.org/graphql" },
      },
    };
    const tree = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    );
    loadDataset.mockClear();
    pageState.searchRun += 1;
    tree.rerender(React.createElement(SceneFeedView, { view: "search" }));
    expect(loadDataset).toHaveBeenCalledWith("search", true);
  });

  it("submits on Enter, not while typing", () => {
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    ).container;
    const input = content.querySelector(
      ".search-term-input input"
    ) as HTMLInputElement;
    fireEvent.input(input, { target: { value: "SSIS-123" } });
    expect(submitSearch).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(submitSearch).toHaveBeenCalledWith("SSIS-123");
  });

  it("drops unreleased and wanted rows from the window it holds", () => {
    setPageSize(10);
    pageState.search = "query";
    pageState.criteria = [
      JSON.stringify({
        type: "released",
        modifier: "INCLUDES",
        value: ["released"],
      }),
      JSON.stringify({
        type: "scene_state",
        modifier: "INCLUDES",
        value: ["normal"],
      }),
    ];
    pageState.d = {
      search: {
        items: [
          item(1),
          item(2, {
            scene: { id: "2", title: "future", release_date: "2099-01-01" },
          }),
          item(3, { state: "wanted" }),
        ],
        total: 250,
        source: { endpoint: "https://javstash.org/graphql" },
      },
    };
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    ).container;
    expect(cards(content)).toBe(1);
    // The window is the one the source answered; the status says so.
    expect(content.querySelector(".sdl-toolbar-status")?.textContent).toContain(
      "250"
    );
  });

  it("keeps the whole window and state set, not the one word the toolbar shows", () => {
    setPageSize(10);
    pageState.search = "query";
    // A frozen quick control shows one word for each of these; the search
    // window must still hold the rows the criteria name.
    pageState.criteria = [
      JSON.stringify({
        type: "released",
        modifier: "INCLUDES",
        value: ["upcoming"],
      }),
      JSON.stringify({
        type: "scene_state",
        modifier: "INCLUDES",
        value: ["wanted", "ignored"],
      }),
    ];
    pageState.d = {
      search: {
        items: [
          // Released rows are outside an upcoming-only window.
          item(1),
          item(2, { state: "wanted" }),
          item(3, { state: "ignored" }),
          // Both decided states survive, though the button shows one.
          item(4, {
            state: "wanted",
            scene: { id: "4", title: "future", release_date: "2099-01-01" },
          }),
          item(5, {
            state: "ignored",
            scene: { id: "5", title: "later", release_date: "2099-01-01" },
          }),
        ],
        total: 5,
        source: { endpoint: "https://javstash.org/graphql" },
      },
    };

    const content = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    ).container;

    expect(cards(content)).toBe(2);
  });

  it("pages the window it fetched", () => {
    setPageSize(2);
    pageState.search = "query";
    pageState.criteria = [
      JSON.stringify({
        type: "scene_state",
        modifier: "INCLUDES",
        value: ["normal"],
      }),
    ];
    pageState.d = {
      search: { items: [item(1), item(2), item(3)], total: 3 },
    };
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    ).container;
    expect(cards(content)).toBe(2);
    expect(content.querySelector(".sdl-tab-footer .sdl-pager")).not.toBeNull();
  });
});

describe("the toolbar's manual box", () => {
  it("commits on Enter instead of on every keystroke", () => {
    const onSearch = vi.fn();
    const onSubmit = vi.fn();
    const content = renderTree(
      React.createElement(FilteredToolbar, {
        search: "",
        onSearch,
        manual: true,
        onSubmit,
        sortDirection: "desc",
        onSortDirection: vi.fn(),
        perPage: 40,
        onPerPage: vi.fn(),
        zoom: 0,
        onZoom: vi.fn(),
        releasedOnly: true,
        onReleasedOnly: vi.fn(),
      })
    ).container;
    const input = content.querySelector(
      ".search-term-input input"
    ) as HTMLInputElement;
    fireEvent.input(input, { target: { value: "abc" } });
    expect(onSearch).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledWith("abc");
  });
});
