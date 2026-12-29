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
import { setPageActions } from "@/features/core/context";
import { viewDataKeys } from "@/features/discover/page-data";
import { setPageSize } from "@/features/core/state";
import { sortItems } from "@/lib/sort-items";
import { SceneFeedView } from "@/features/scenes/view";
import { FilteredToolbar } from "@/ui/scene-list/filtered-toolbar";
import { installReactDom } from "./helpers/react-dom";
import {
  pageSnapshot,
  seedPageDatasets,
  seedPageErrors,
  seedPageLoading,
  setPageQuery,
} from "./helpers/page-store";

const submitSearch = vi.fn();
const setSearchBy = vi.fn();
const loadDataset = vi.fn(() => Promise.resolve());
const setPage = vi.fn();
const setSort = vi.fn();
const setFilter = vi.fn();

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
  seedPageDatasets({});
  seedPageErrors({});
  seedPageLoading({});
  setPageQuery({ search: "" });
  setPageQuery({ searchBy: "code" });
  setPageQuery({ searchRun: 0 });
  setPageQuery({ page: 1 });
  setPageQuery({ sortKey: "date" });
  setPageQuery({ sortDir: "desc" });
  setPageQuery({ sortSeed: 0 });
  setPageQuery({ criteria: [] });
  setPageActions({
    switchView: vi.fn(),
    ensureData: vi.fn(),
    loadDataset,
    setPage,
    setSort,
    setFilter,
    submitSearch,
    setSearchBy,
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

  it("opens in date order like the other non-ranking lists", () => {
    expect(defaultSortFor("search").key).toBe("date");
    expect(sortAllowed("search", "date")).toBe(true);
    expect(
      sortOptions("search").some((option) => option.value === "relevance")
    ).toBe(false);
  });

  it("marks the plugin's own sort keys for the menu", () => {
    const options = sortOptions("latest");
    expect(options.find((option) => option.value === "marked")?.plugin).toBe(
      true
    );
    expect(options.find((option) => option.value === "date")?.plugin).toBe(
      undefined
    );
  });

  it("keeps the arriving order for the ranking's own sort", () => {
    const rows = [item(3), item(1), item(2)];
    const sorted = sortItems(rows, { key: "hot", dir: "desc" });
    expect(sorted.map((row) => row.scene.id)).toEqual(["3", "1", "2"]);
  });
});

describe("the search view", () => {
  it("draws its prompt and asks the source nothing until a term is submitted", () => {
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    ).container;
    expect(content.querySelector(".sdl-list-empty")?.textContent).toContain(
      "code"
    );
    expect(loadDataset).not.toHaveBeenCalled();
  });

  it("switches between code and title search and re-reads", () => {
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    ).container;
    const buttons = content.querySelectorAll(".sdl-search-by .btn");
    expect(buttons).toHaveLength(2);
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(buttons[1] as HTMLElement);
    expect(setSearchBy).toHaveBeenCalledWith("title", "");
  });

  it("switches the field using the text currently in the box", () => {
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    ).container;
    const input = content.querySelector(
      ".search-term-input input"
    ) as HTMLInputElement;
    fireEvent.input(input, { target: { value: "NEW" } });
    const buttons = content.querySelectorAll(".sdl-search-by .btn");
    fireEvent.click(buttons[1] as HTMLElement);
    expect(setSearchBy).toHaveBeenCalledWith("title", "NEW");
  });

  it("draws the loading panel for a term with no answer yet", () => {
    setPageQuery({ search: "SSIS-123" });
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    ).container;
    // A cold read sets its flag without a repaint; the pane must still say
    // it is waiting instead of leaving the grid blank.
    expect(content.querySelector(".LoadingIndicator")).not.toBeNull();
  });

  it("reads the term an address names, freshly", () => {
    setPageQuery({ search: "SSIS-123" });
    renderTree(React.createElement(SceneFeedView, { view: "search" }));
    expect(loadDataset).toHaveBeenCalledTimes(1);
    // A cached answer belongs to the previous term or source; the ask reads.
    expect(loadDataset).toHaveBeenCalledWith("search", true);
  });

  it("moves a page past the end through the address", () => {
    setPageSize(10);
    setPageQuery({ search: "x" });
    setPageQuery({ page: 3 });
    seedPageDatasets({
      search: {
        items: [item(1), item(2)],
        count: 2,
        fetched: 2,
        sourceTotal: 2,
        source: { endpoint: "https://javstash.org/graphql" },
      },
    });

    renderTree(React.createElement(SceneFeedView, { view: "search" }));

    expect(setPage).toHaveBeenCalledWith(1);
  });

  it("re-reads a page the rows were not read for", () => {
    setPageQuery({ search: "SSIS-123" });
    setPageQuery({ page: 1 });
    seedPageDatasets({
      search: {
        items: [item(1)],
        count: 41,
        fetched: 41,
        sourceTotal: 41,
        offset: 40,
        limit: 40,
        source: { endpoint: "https://javstash.org/graphql", host: "javstash" },
      },
    });

    renderTree(React.createElement(SceneFeedView, { view: "search" }));

    // Re-selecting the tab or stepping through history moves the page number
    // without a read; the rows on screen are still page 2's.
    expect(loadDataset).toHaveBeenCalledWith("search");
  });

  it("re-reads when a term is submitted over a cached answer", () => {
    setPageQuery({ search: "SSIS-123" });
    seedPageDatasets({
      search: {
        items: [],
        count: 0,
        fetched: 0,
        sourceTotal: 0,
        source: { endpoint: "https://javstash.org/graphql" },
      },
    });
    const tree = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    );
    loadDataset.mockClear();
    setPageQuery({ searchRun: pageSnapshot().searchRun + 1 });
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

  it("keeps the submitted term in the model a filter applies", () => {
    setPageQuery({ search: "SSIS-123" });
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    ).container;
    const owned = content.querySelector(
      "[data-sdl-owned-toggle]"
    ) as HTMLElement;
    fireEvent.click(owned);
    // The filter writes the model back to the page; a model without the term
    // would clear the search box with it.
    expect(setFilter).toHaveBeenCalledTimes(1);
    const model = setFilter.mock.calls[0]?.[0] as { searchTerm: string };
    expect(model.searchTerm).toBe("SSIS-123");
  });

  it("pages the window the store answered", () => {
    setPageSize(2);
    setPageQuery({ search: "query" });
    seedPageDatasets({
      search: {
        items: [item(1), item(2)],
        count: 3,
        fetched: 3,
        sourceTotal: 3,
        source: { endpoint: "https://javstash.org/graphql" },
      },
    });
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "search" })
    ).container;
    // The page draws the rows the read answered; the third row is page 2.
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
