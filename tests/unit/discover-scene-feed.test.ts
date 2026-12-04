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
import { setLocale } from "@/lib/i18n";
import { setPageActions } from "@/features/discover/context";
import { installReactDom } from "./helpers/react-dom";
import { pageState, setPageSize } from "@/features/discover/state";
import {
  feedScope,
  SceneFeedView,
  streamNoteText,
} from "@/features/discover/views/scene-feed";

const render = vi.fn();
const setSort = vi.fn();
const setPage = vi.fn();
const refreshDataset = vi.fn();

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
  installReactDom();
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  pageState.d = {};
  pageState.err = {};
  pageState.loading = {};
  pageState.refreshing = {};
  pageState.search = "";
  pageState.page = 1;
  pageState.sortKey = "date";
  pageState.sortDir = "desc";
  pageState.sortSeed = 0;
  pageState.ceilings = {};
  setPageActions({
    render,
    switchView: vi.fn(),
    ensureData: vi.fn(),
    ensureViewData: vi.fn(),
    openPerfFilter: vi.fn(),
    openPerformer: vi.fn(),
    toast: vi.fn(),
    callGQL: vi.fn(),
    setSort,
    setPage,
    refreshDataset,
  });
});

describe("the picker scope of a feed", () => {
  it("asks only about the rows the list can show", () => {
    // Every feed lists missing-only rows. Without the flag the sidebar
    // offered the entities of scenes the library already owns, so a list
    // with nothing left to show still had options in every section.
    expect(feedScope("subscribed", { since: "2026-11-03" })).toEqual({
      missing_only: true,
      subscribed_only: true,
      since: "2026-11-03",
    });
    expect(feedScope("subscribed", undefined)).toEqual({
      missing_only: true,
      subscribed_only: true,
    });
    expect(feedScope("cached", undefined)).toEqual({ missing_only: true });
    expect(feedScope("trending", undefined)).toEqual({
      missing_only: true,
      stream: "trend",
    });
  });
});

describe("a page past the end", () => {
  it("draws the rows the read answered, without slicing them again", () => {
    // The read owns the window now: a page past the end is the dataset's
    // concern (it steps back and remembers the ceiling), and the view draws
    // exactly what that page answered.
    setPageSize(10);
    pageState.page = 3;
    pageState.d = { subscribed: { items: [scene(1), scene(2)] } };

    const content = renderTree(
      React.createElement(SceneFeedView, { view: "subscribed" })
    ).container;

    expect(setPage).not.toHaveBeenCalledWith(1);
    expect(content.querySelectorAll(".scene-card")).toHaveLength(2);
  });
});

describe("the scene-feed view", () => {
  it("shows the loading panel without its dataset, and keeps the mode row", () => {
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "subscribed" })
    ).container;
    expect(content.querySelector(".sdl-dp-state")).not.toBeNull();
    // The switch stays: only the list is loading.
    const tabs = content.querySelectorAll(".sdl-dp-modes .sdl-dp-tab");
    expect(tabs).toHaveLength(5);
    expect(content.querySelector(".sdl-dp-modes")?.textContent).toContain(
      "Cached"
    );
    expect(content.querySelector(".sdl-dp-modes")?.textContent).toContain(
      "Search"
    );
  });

  it("opens the filter dialog on a list with no rows", () => {
    // The shell swaps its children for the empty panel, so a dialog rendered
    // among those children could not open until some later render brought
    // them back — clicking the filter button looked like a dead control, and
    // the dialog appeared after switching to another list.
    pageState.criteria = [];
    pageState.d = { subscribed: { items: [], complete: true, count: 0 } };
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "subscribed" })
    ).container;
    expect(content.querySelector(".sdl-dp-state")).not.toBeNull();
    expect(content.querySelector(".sdl-filter-dialog")).toBeNull();

    fireEvent.click(content.querySelector(".sdl-filter-button") as Element);

    expect(content.querySelector(".sdl-filter-dialog")).not.toBeNull();
  });

  it("pages the list from the server's count", () => {
    // The page holds the rows the store answered; the pager's reach is the
    // filtered count, not the rows this one page carries.
    setPageSize(2);
    pageState.d = {
      subscribed: {
        items: [scene(1), scene(2)],
        offset: 0,
        limit: 2,
        count: 214,
        total: 214,
        stored: 214,
        complete: true,
        exhaustive: true,
      },
    };
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "subscribed" })
    ).container;
    expect(content.querySelectorAll(".scene-card")).toHaveLength(2);
    expect(content.querySelector(".sdl-tab-footer .sdl-pager")).not.toBeNull();
    expect(content.textContent).toContain("214");
  });

  it("locks the cache switch on the lists that only read the store", () => {
    // The subscription feed and the cached list never ask a source, so their
    // switch is drawn on and disabled: it states the list's nature instead of
    // offering a choice the read would ignore.
    pageState.d = { subscribed: { items: [scene(1)] } };
    const subscribed = renderTree(
      React.createElement(SceneFeedView, { view: "subscribed" })
    ).container;
    const locked = subscribed.querySelector(
      "[data-sdl-cache-toggle]"
    ) as HTMLButtonElement | null;
    expect(locked).not.toBeNull();
    expect(locked?.disabled).toBe(true);
    expect(locked?.className).toContain("btn-primary");
    expect(locked?.getAttribute("aria-pressed")).toBe("true");

    pageState.d = { cached: { items: [scene(1)] } };
    const cachedView = renderTree(
      React.createElement(SceneFeedView, { view: "cached" })
    ).container;
    expect(
      (cachedView.querySelector("[data-sdl-cache-toggle]") as HTMLButtonElement)
        .disabled
    ).toBe(true);

    // The source-backed lists keep the switch as a switch.
    pageState.d = {
      newest: { items: [scene(1)], count: 1, total: 1, stored: 1 },
    };
    const newest = renderTree(
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    const live = newest.querySelector(
      "[data-sdl-cache-toggle]"
    ) as HTMLButtonElement | null;
    expect(live).not.toBeNull();
    expect(live?.disabled).toBe(false);

    // A wanted or ignored view reads the plugin's own decisions; the server
    // never walks a source for one, so the switch locks there too.
    pageState.criteria = [
      JSON.stringify({
        type: "scene_state",
        modifier: "INCLUDES",
        value: ["wanted"],
      }),
    ];
    const wanted = renderTree(
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(
      (wanted.querySelector("[data-sdl-cache-toggle]") as HTMLButtonElement)
        .disabled
    ).toBe(true);
    pageState.criteria = [];
  });

  it("locks the cache switch when the sort needs stored rows", () => {
    // The newest feed is date-descending only; any other order — another key,
    // or the same date reversed — reads the store instead.
    pageState.d = {
      newest: { items: [scene(1)], count: 1, total: 1, stored: 1 },
    };
    pageState.sortKey = "duration";
    pageState.sortDir = "desc";
    const sorted = renderTree(
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    const toggle = sorted.querySelector(
      "[data-sdl-cache-toggle]"
    ) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(toggle.className).toContain("btn-primary");
    expect(toggle.getAttribute("aria-label")).toBe(
      "Sorted locally: this list reads the cache"
    );
    pageState.sortKey = "date";

    pageState.sortDir = "asc";
    const reversed = renderTree(
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(
      (reversed.querySelector("[data-sdl-cache-toggle]") as HTMLButtonElement)
        .disabled
    ).toBe(true);
    pageState.sortDir = "desc";
  });

  it("locks the cache switch when a search needs stored rows", () => {
    // A source has no search; the newest list answers from the store instead.
    pageState.d = {
      newest: { items: [scene(1)], count: 1, total: 1, stored: 1 },
    };
    pageState.search = "alpha";
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    const toggle = content.querySelector(
      "[data-sdl-cache-toggle]"
    ) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute("aria-label")).toBe(
      "Search needs stored rows: this list reads the cache"
    );
    pageState.search = "";
  });

  it("offers the reshuffle button only while the sort is random", () => {
    pageState.d = {
      newest: { items: [scene(1)], count: 1, total: 1, stored: 1 },
    };
    pageState.sortKey = "random";
    pageState.sortDir = "desc";
    pageState.sortSeed = 5;
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    const bar = content.querySelector(".sort-by-select");
    // Toggle, direction, and the reshuffle Stash draws for a random sort.
    expect(bar?.querySelectorAll("button")).toHaveLength(3);
    const reshuffle = bar?.querySelectorAll("button")[2] as HTMLButtonElement;
    reshuffle.click();
    expect(setSort).toHaveBeenCalledWith("random", "desc");

    pageState.sortKey = "date";
    const plain = renderTree(
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(
      plain.querySelector(".sort-by-select")?.querySelectorAll("button")
    ).toHaveLength(2);
  });

  it("locks the cache switch once the view's rows are all stored", () => {
    // Two stored pages are everything this view will ever hold, so the switch
    // is a statement — while the read keeps following the effective setting,
    // so a 12-hour refresh can make the list incomplete and unlock it again.
    pageState.d = {
      newest: {
        items: [scene(1)],
        count: 1,
        total: 5000,
        stored: 200,
        complete: false,
      },
    };
    const capped = renderTree(
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    const toggle = capped.querySelector(
      "[data-sdl-cache-toggle]"
    ) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute("aria-label")).toBe(
      "Stored to the limit (200): this list will not fetch more"
    );

    pageState.d = {
      newest: {
        items: [scene(1)],
        count: 1,
        total: 1,
        stored: 100,
        complete: true,
      },
    };
    const whole = renderTree(
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(
      (
        whole.querySelector("[data-sdl-cache-toggle]") as HTMLButtonElement
      ).getAttribute("aria-label")
    ).toBe("Stored whole: this list no longer reads the source");
  });

  it("reports an empty search, and an empty window differently", () => {
    // The search runs in the store, so the view is told whether the rows it
    // got are an empty result or an empty list.
    pageState.search = "nothing-matches";
    // A store read answers the whole filtered list: an empty count is a list
    // with nothing in it, not a page of a longer one.
    pageState.d = {
      subscribed: {
        items: [],
        count: 0,
        total: 0,
        stored: 0,
        complete: true,
        exhaustive: true,
      },
    };
    const searched = renderTree(
      React.createElement(SceneFeedView, { view: "subscribed" })
    ).container;
    expect(searched.textContent).toContain("No matching scenes");

    pageState.search = "";
    const empty = renderTree(
      React.createElement(SceneFeedView, { view: "subscribed" })
    ).container;
    expect(empty.textContent).toContain("Nothing here yet");
  });

  it("draws the window a streamed read answered, uncut", () => {
    // The read is keyed by the page, so its rows are exactly one page's worth:
    // slicing them again by the page size would drop half of them.
    setPageSize(1);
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
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(content.querySelectorAll(".scene-card")).toHaveLength(2);
  });

  it("takes the pager's extent from the server, not from the rows in hand", () => {
    setPageSize(40);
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
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(paged.querySelector(".sdl-tab-footer .sdl-pager")).not.toBeNull();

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
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(single.querySelector(".sdl-tab-footer .sdl-pager")).toBeNull();
  });

  it("marks both capped feeds with a plus", () => {
    setPageSize(40);
    pageState.d = {
      trending: {
        items: [scene(1)],
        offset: 120,
        limit: 40,
        count: 40,
        matched: 149,
        total: 13568,
        stored: 200,
        complete: false,
      },
    };
    const settled = renderTree(
      React.createElement(SceneFeedView, { view: "trending" })
    ).container;
    const index = settled.querySelector(".sdl-tab-index .paginationIndex");
    expect(index?.textContent).toContain("149+");
    expect(index?.querySelector("[title]")?.getAttribute("title")).toBe(
      "Total is approximate"
    );

    // Before the two stored pages are in, the total is the capped reach, not
    // the rows the filters have left; it is still a plus.
    pageState.d = {
      trending: {
        items: [scene(1)],
        offset: 0,
        limit: 40,
        count: 40,
        matched: 50,
        total: 13568,
        stored: 100,
        complete: false,
      },
    };
    const open = renderTree(
      React.createElement(SceneFeedView, { view: "trending" })
    ).container;
    expect(
      open.querySelector(".sdl-tab-index .paginationIndex")?.textContent
    ).toContain("200+");

    // The newest feed is a truncated window of a much larger source; its
    // reach is also drawn with a plus.
    pageState.d = {
      newest: {
        items: [scene(1)],
        offset: 0,
        limit: 40,
        count: 200,
        total: 398276,
        stored: 200,
        complete: false,
      },
    };
    const latest = renderTree(
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(
      latest.querySelector(".sdl-tab-index .paginationIndex")?.textContent
    ).toContain("200+");
  });

  it("stops offering a page the store had nothing for", () => {
    setPageSize(40);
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
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    // Without the ceiling the count would offer a second page; the store has
    // already answered that window with nothing.
    expect(content.querySelector(".sdl-tab-footer .sdl-pager")).toBeNull();
  });

  it("keeps a decision view to the rows the store holds", () => {
    // Three wanted scenes: a page turn has nothing more to find, so the
    // index counts three and no pager is drawn.
    setPageSize(40);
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
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(content.querySelectorAll(".scene-card")).toHaveLength(3);
    expect(content.querySelector(".sdl-tab-footer .sdl-pager")).toBeNull();
  });

  it("says what the list answers and when its head was refreshed", () => {
    const extent = {
      total: 2000,
      jumpPages: 3,
      cached: 90,
    };
    expect(
      streamNoteText({ confirmedAt: Date.now() - 2 * 3_600_000 }, extent)
    ).toBe("90 fetched · refreshed 2 hours ago");
    // Nothing confirmed yet is said, rather than a fake age.
    expect(streamNoteText({ confirmedAt: 0 }, extent)).toBe(
      "90 fetched · not refreshed yet"
    );
    // A list that is not windowed (Subscribed) carries no note.
    expect(streamNoteText({ confirmedAt: Date.now() }, null)).toBe("");
    // While a re-read runs, the age is replaced rather than appended.
    expect(
      streamNoteText(
        { confirmedAt: Date.now() - 3_600_000 },
        extent,
        "refreshing"
      )
    ).toBe("90 fetched · refreshing…");
    expect(
      streamNoteText({ confirmedAt: Date.now() - 3_600_000 }, extent, "failed")
    ).toBe("90 fetched · refresh failed");
  });

  it("keeps the rows and says it is refreshing while they are re-read", () => {
    setPageSize(40);
    pageState.d = {
      newest: {
        items: [scene(1)],
        offset: 0,
        limit: 40,
        count: 90,
        total: 90,
        stored: 100,
        confirmedAt: Date.now() - 2 * 3_600_000,
      },
    };
    pageState.refreshing = { newest: true };
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(content.querySelectorAll(".scene-card")).toHaveLength(1);
    expect(content.querySelector(".sdl-toolbar-status")?.textContent).toBe(
      "90 fetched · refreshing…"
    );
    expect(content.querySelector(".sdl-note-retry")).toBeNull();
  });

  it("offers the retry beside a failed refresh without dropping its rows", () => {
    setPageSize(40);
    pageState.d = {
      newest: {
        items: [scene(1)],
        offset: 0,
        limit: 40,
        count: 90,
        total: 90,
        stored: 100,
        confirmedAt: Date.now() - 2 * 3_600_000,
      },
    };
    pageState.err = { newest: new Error("source down") };
    const content = renderTree(
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(content.querySelectorAll(".scene-card")).toHaveLength(1);
    expect(content.querySelector(".sdl-toolbar-status")?.textContent).toBe(
      "90 fetched · refresh failed"
    );
    const retry = content.querySelector(
      ".sdl-note-retry"
    ) as HTMLElement | null;
    expect(retry).not.toBeNull();
    retry?.click();
    expect(refreshDataset).toHaveBeenCalledWith("newest");
  });

  it("swaps the grid for Stash's loading panel while a page is read", () => {
    // A page turn is a query: the entity tab swaps its grid for the loading
    // panel and hides the index, and so does this list.
    setPageSize(40);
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
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(content.querySelector(".LoadingIndicator")).not.toBeNull();
    expect(content.querySelectorAll(".scene-card")).toHaveLength(0);
    expect(content.querySelector(".paginationIndex")).toBeNull();
  });

  it("draws no pager for a decision view with nothing in it", () => {
    // Two hundred rows are stored and none of them is hidden: an empty list,
    // not "1-40 of 200".
    setPageSize(40);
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
      React.createElement(SceneFeedView, { view: "newest" })
    ).container;
    expect(content.textContent).toContain("Nothing here yet");
    expect(content.querySelector(".sdl-tab-footer .sdl-pager")).toBeNull();
  });
});
