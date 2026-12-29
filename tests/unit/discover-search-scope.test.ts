// @vitest-environment jsdom
/**
 * The search pane's filter sections are scoped to its window.
 *
 * A feed's pickers offer the entities of the rows the feed lists; the search
 * pane's rows are the window the submitted term found, and its sections must
 * follow the same rule instead of listing the whole catalog.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/features/core/context";

import { SceneFeedView } from "@/features/scenes/view";
import { installReactDom } from "./helpers/react-dom";
import {
  seedPageDatasets,
  seedPageErrors,
  seedPageLoading,
  setPageQuery,
} from "./helpers/page-store";

const { filterOptions } = vi.hoisted(() => ({
  filterOptions: vi.fn(),
}));

vi.mock("@/features/filter", () => ({
  useSceneFilter: (options: unknown) => {
    filterOptions(options);
    return {
      button: null,
      tags: null,
      dialog: null,
      sidebar: null,
      sidebarOpen: false,
      setSidebarOpen: vi.fn(),
      openDialog: vi.fn(),
    };
  },
}));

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
  setPageQuery({ criteria: [] });
  setPageActions({
    switchView: vi.fn(),
    ensureData: vi.fn(),
    loadDataset: vi.fn(() => Promise.resolve()),
    setPage: vi.fn(),
    setSort: vi.fn(),
    setFilter: vi.fn(),
    submitSearch: vi.fn(),
    openPerformerFilter: vi.fn(),
    openPerformer: vi.fn(),
    toast: vi.fn(),
    callGQL: vi.fn(),
  });
});

describe("the search pane's filter sections", () => {
  it("offer the entities of the submitted term's window", () => {
    setPageQuery({ search: "SSIS-123" });
    seedPageDatasets({
      search: {
        query: "SSIS-123",
        by: "code",
        windowAt: 42,
        items: [],
        count: 0,
        fetched: 0,
        sourceTotal: 0,
        source: { endpoint: "https://javstash.org/graphql" },
      },
    });

    render(React.createElement(SceneFeedView, { view: "search" }));

    const calls = filterOptions.mock.calls;
    const options = calls[calls.length - 1]?.[0] as {
      endpoint: string;
      scope: Record<string, unknown>;
    };
    expect(options.endpoint).toBe("https://javstash.org/graphql");
    expect(options.scope).toEqual({
      search_term: "SSIS-123",
      search_by: "code",
      search_window_at: 42,
    });
  });
});
