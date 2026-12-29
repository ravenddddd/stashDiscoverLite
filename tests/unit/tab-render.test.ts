// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoxScene } from "@/api/box-types";
import type { StashBox } from "@/data/source-rows";
import type { EntityWorkItem } from "@/data/entity-works";
import { sessionState } from "@/features/discover-tab/state/session";
import { sceneFilterValues } from "@/config/list-preferences";
import { seedEntityCriteriaValues } from "@/features/entities/criteria";
import { multiValuesOf } from "@/features/filter/criteria";
import { t } from "@/lib/i18n";
import {
  getTabHandlers,
  setTabHandlers,
} from "@/features/discover-tab/state/handlers";
import { missingTotal, tabPages } from "@/features/discover-tab/data/sources";
import { TabPane } from "@/features/discover-tab/ui/tab-pane";
const seedRead = vi.hoisted(() => vi.fn());
vi.mock("@/data/scene-window", () => ({
  streamSceneWindow: () => ({
    read: (...args: unknown[]) => seedRead(...args),
  }),
}));
vi.mock("@/lib/image-cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/image-cache")>()),
  prefetchImages: vi.fn(),
}));

const decisionState = vi.hoisted(() => ({ hidden: new Set<string>() }));

vi.mock("../../src/stores/decisions", () => ({
  decisionKindOf: (endpoint: string, id: string) =>
    decisionState.hidden.has(`${endpoint}:${id}`.toLowerCase())
      ? "hidden"
      : null,
  decisionsLoaded: () => true,
  useDecisions: (
    selector: (state: {
      decisions: Map<string, string>;
      loaded: boolean;
    }) => unknown
  ) => selector({ decisions: new Map(), loaded: true }),
  markedAt: () => 0,
  set: async (_kind: string, endpoint: string, id: string) => {
    const key = `${endpoint}:${id}`.toLowerCase();
    decisionState.hidden.add(key);
    return { ok: true, key };
  },
  clear: async (_kind: string, endpoint: string, id: string) => {
    const key = `${endpoint}:${id}`.toLowerCase();
    decisionState.hidden.delete(key);
    return { ok: true, key };
  },
  clearKey: async () => ({ ok: true }),
  subscribe: () => () => undefined,
  reload: async () => undefined,
  whenReady: async () => undefined,
}));

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
// @ts-expect-error -- untyped on purpose
import { createRoot } from "react-dom/client";
import { cleanup, render } from "@testing-library/react";

const applySceneFilter = vi.fn();
const retryLoad = vi.fn();
vi.mock("@/features/discover-tab/controller", () => ({
  applySceneFilter: (...args: unknown[]) => applySceneFilter(...args),
  changePerPage: vi.fn(),
  goToPage: vi.fn(),
  loadMissingScenes: vi.fn(),
  refreshTab: vi.fn(),
  retryLoad: () => retryLoad(),
  scanEntity: vi.fn(),
  scanLatest: vi.fn(),
  setSearchQuery: vi.fn(),
  setSort: vi.fn(),
  setSource: vi.fn(),
}));

const DEFAULT_CRITERIA = seedEntityCriteriaValues([], sceneFilterValues({}));

/** The criterion values of the model the toolbar quick control applied. */
function applied(key: Parameters<typeof multiValuesOf>[1]): string[] {
  return multiValuesOf(applySceneFilter.mock.calls[0]?.[0], key);
}

const BOX: StashBox = {
  name: "StashDB",
  endpoint: "https://stashdb.org/graphql",
};

function scene(overrides: Partial<BoxScene> = {}): BoxScene {
  return {
    id: "scene-1",
    title: "Scene 1",
    code: "ABC-001",
    details: "",
    release_date: "2026-10-01",
    duration: 0,
    urls: [],
    studio: null,
    performers: [],
    tags: [],
    images: [],
    ...overrides,
  };
}

function item(overrides: Partial<BoxScene> = {}): EntityWorkItem {
  return {
    box: BOX,
    boxName: "StashDB",
    endpoint: BOX.endpoint,
    scene: scene(overrides),
  };
}

let container: HTMLElement;
let view: ReturnType<typeof render> | null = null;

function renderUI(element: unknown): void {
  if (view) view.rerender(element);
  else {
    view = render(element);
    container = view.container;
  }
}

function mountPane(): void {
  const pane = document.createElement("div");
  pane.className = "sdl-tab-pane";
  document.body.appendChild(pane);
}

beforeEach(() => {
  vi.clearAllMocks();
  tabPages.reset();
  decisionState.hidden.clear();
  document.body.innerHTML = "";
  localStorage.clear();
  Object.assign(sessionState, {
    performerId: "1",
    performerName: "",
    entityType: "performer",
    loadError: "",
    pageLoading: false,
    viewState: "content",
    errorKind: "",
    loadInitiated: true,
    allBoxes: [],
    performerStashIds: [],
    droppedByWindow: 0,
    preferredFallback: false,
    perPage: 40,
    currentPage: 1,
    sortDir: "DESC",
    searchQuery: "",
    criteria: [...DEFAULT_CRITERIA],
    sortKey: "date",
    windowRelaxed: false,
    queryBoxes: [],
    cachedMissing: [],
    findOpen: false,
    tabFetchedAt: 0,
    filteredCount: 0,
    revision: 0,
    refreshing: false,
    refreshFailed: false,
    tabOwnedFailed: false,
    sourceEndpoint: "",
    sourceOptions: [],
  });

  (
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const client = (
    window as unknown as {
      PluginApi: { ReactDOMClient?: unknown };
    }
  ).PluginApi;
  client.ReactDOMClient = {
    createRoot: (element: Element) => createRoot(element),
  };
});

afterEach(() => {
  cleanup();
  view = null;
});

/** Seed the page machine with a window, as a read would. */
async function seedWindow(
  matched: number,
  reach = matched,
  whole = false
): Promise<void> {
  Object.assign(sessionState, {
    entityType: "performer",
    queryBoxes: [{ endpoint: "https://box.test/graphql", name: "Box" }],
    boxStashIds: { "https://box.test/graphql": ["p1"] },
  });
  seedRead.mockResolvedValue({
    items: [],
    count: matched,
    window: { matched, reach, whole, ended: false },
    ended: false,
    refreshed: false,
    fetchedAt: 1,
    owned: null,
  });
  await tabPages.restart();
}

describe("the derived view", () => {
  it("draws the toolbar and the cards from the store", async () => {
    mountPane();
    await seedWindow(2, 2, true);
    sessionState.filteredCount = 2;
    sessionState.cachedMissing = [item({ id: "a" }), item({ id: "b" })];
    renderUI(React.createElement(TabPane, null));

    expect(container.querySelector(".filtered-list-toolbar")).not.toBeNull();
    expect(missingTotal()).toBe(2);
    expect(container.querySelectorAll(".scene-card")).toHaveLength(2);
  });

  it("keeps the last page reachable when the source count lags", async () => {
    // Sync wrote twenty rows the cached source count does not know about yet;
    // the pager must not stop short of what the store can already serve.
    mountPane();
    // The read held 1020 matching rows even though the source count lagged.
    await seedWindow(1020, 1020);

    expect(missingTotal()).toBe(1020);
  });

  it("names the cache and the confirmation under the index", () => {
    mountPane();
    sessionState.filteredCount = 198;
    sessionState.tabFetchedAt = Date.now() - 3_600_000;

    renderUI(React.createElement(TabPane, null));

    const status = container.querySelector(".sdl-toolbar-status");
    expect(status?.textContent).toContain("198 fetched");
    expect(status?.textContent).toContain("refreshed 1 hour ago");
  });

  it("publishes what the list has cached and when it was confirmed", () => {
    mountPane();
    sessionState.filteredCount = 198;
    sessionState.tabFetchedAt = 1_700_000_000_000;

    renderUI(React.createElement(TabPane, null));

    const status = container.querySelector(".sdl-toolbar-status");
    expect(status?.textContent).toContain("198 fetched");
  });

  it("shows an empty catalog like native: 0-0 of 0, empty grid", () => {
    mountPane();
    sessionState.cachedMissing = [];
    renderUI(React.createElement(TabPane, null));

    expect(container.querySelector(".paginationIndex")?.textContent).toContain(
      "0-0 of 0"
    );
    expect(container.querySelectorAll(".scene-card")).toHaveLength(0);
    expect(container.querySelector(".ErrorMessage")).toBeNull();
  });

  it("publishes the catalog-read error as a notice", () => {
    mountPane();
    sessionState.viewState = "fatal";
    sessionState.loadError = "backend unavailable";

    renderUI(React.createElement(TabPane, null));

    expect(container.querySelector(".ErrorMessage")?.textContent).toContain(
      "backend unavailable"
    );
  });

  it("explains an entity with no stash-box link", () => {
    mountPane();
    sessionState.viewState = "";
    sessionState.entityLinks = 0;
    sessionState.queryBoxes = [];

    renderUI(React.createElement(TabPane, null));

    const note = container.querySelector(".sdl-empty-note");
    expect(note?.querySelector("h4")?.textContent).toBe(
      t("sdl.discoverTab.source.noLink")
    );
    expect(note?.querySelector("p")?.textContent).toBe(
      t("sdl.discoverTab.source.noLinkHint")
    );
    // The action opens Stash's own edit panel, where the link is added.
    expect(note?.querySelector("button")?.textContent).toBe(
      t("native.actions.edit")
    );
    // Nothing here describes a result set: no toolbar, index or grid.
    expect(container.querySelector(".filtered-list-toolbar")).toBeNull();
    expect(container.querySelector(".paginationIndex")).toBeNull();
    expect(container.querySelector(".sdl-scene-grid")).toBeNull();
  });

  it("explains links that no enabled source carries", () => {
    mountPane();
    sessionState.viewState = "";
    sessionState.entityLinks = 1;
    sessionState.queryBoxes = [];

    renderUI(React.createElement(TabPane, null));
    // The action is the plugin's settings view, where a source is enabled.
    const action = container.querySelector(".sdl-empty-note a");
    expect(action?.getAttribute("href")).toContain(
      "/plugins/stashDiscoverLite/settings"
    );
    expect(action?.textContent).toBe(t("sdl.discoverTab.source.openSettings"));
  });

  it("says nothing about a catalogue that is simply empty", () => {
    mountPane();
    sessionState.cachedMissing = [];
    sessionState.viewState = "empty";
    sessionState.entityLinks = 1;
    renderUI(React.createElement(TabPane, null));

    expect(container.querySelector(".sdl-empty-note")).toBeNull();
  });
});

describe("the pane", () => {
  it("renders the native empty state", () => {
    mountPane();
    sessionState.cachedMissing = [];
    renderUI(React.createElement(TabPane, null));

    expect(container.querySelector(".filtered-list-toolbar")).not.toBeNull();
    // The search box is a direct child of the toolbar, as in Stash's own.
    const input = container.querySelector(
      ".filtered-list-toolbar > .search-term-input .clearable-text-field"
    );
    expect(input).not.toBeNull();
    expect(input?.hasAttribute("disabled")).toBe(false);
    expect(container.querySelector(".paginationIndex")?.textContent).toContain(
      "0-0 of 0"
    );
    expect(container.querySelectorAll(".scene-card")).toHaveLength(0);
  });

  it("publishes how far a jump may go from the rows the read answered", async () => {
    mountPane();
    // 10000 scenes on the source, 40 a page. The read matched 2000 missing
    // rows; a jump stops at the pages those rows cover.
    sessionState.perPage = 40;
    await seedWindow(2000, 10000);

    expect(tabPages.knownPages()).toBe(50);
    // A jump stops at the loaded edge; "next" still walks past it.
  });

  it("lets the search read the store while the filmography is paged", () => {
    mountPane();
    sessionState.cachedMissing = [];
    renderUI(React.createElement(TabPane, null));

    // A source has no search, so a query reads stored rows instead of waiting
    // for the whole filmography.
    const input = container.querySelector(
      ".filtered-list-toolbar > .search-term-input .clearable-text-field"
    );
    expect(input?.hasAttribute("disabled")).toBe(false);

    sessionState.searchQuery = "abc";
    renderUI(React.createElement(TabPane, null));
    // The stored-rows read is implied by the search; the box stays usable for
    // the next term.
    expect(
      container
        .querySelector(
          ".filtered-list-toolbar > .search-term-input .clearable-text-field"
        )
        ?.hasAttribute("disabled")
    ).toBe(false);
    sessionState.searchQuery = "";
  });

  it("shows Stash's loading panel in place of the grid while a page is read", () => {
    mountPane();
    sessionState.cachedMissing = Array.from({ length: 80 }, (_, index) =>
      item({ id: `s${index}` })
    );
    sessionState.pageLoading = true;
    renderUI(React.createElement(TabPane, null));

    // Native's `PagedList` swaps its content for `LoadingIndicator`, and the
    // result index goes with it.
    expect(container.querySelector(".LoadingIndicator")).not.toBeNull();
    expect(container.querySelector(".sdl-scene-grid")).toBeNull();
    expect(container.querySelector(".paginationIndex")).toBeNull();
    expect(container.querySelectorAll(".scene-card")).toHaveLength(0);
  });

  it("toggles released-only from the toolbar", () => {
    mountPane();
    renderUI(React.createElement(TabPane, null));

    const toggle = container.querySelector(
      "[data-sdl-released-toggle]"
    ) as HTMLElement;
    expect(toggle).not.toBeNull();
    // On by default: the button is pressed and asks for the filter to open.
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    toggle.click();
    expect(applySceneFilter).toHaveBeenCalledTimes(1);
    expect(applied("released")).toEqual([]);
  });

  it("toggles the library half from the toolbar", () => {
    mountPane();
    renderUI(React.createElement(TabPane, null));

    const toggle = container.querySelector(
      "[data-sdl-owned-toggle]"
    ) as HTMLElement;
    expect(toggle).not.toBeNull();
    // The missing half by default: owned rows are out.
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    toggle.click();
    expect(applySceneFilter).toHaveBeenCalledTimes(1);
    expect(applied("library")).toEqual([]);
  });

  it("cycles the tri-state scene filter from the toolbar", () => {
    mountPane();
    renderUI(React.createElement(TabPane, null));

    const toggle = container.querySelector(
      "[data-sdl-state-toggle]"
    ) as HTMLElement;
    expect(toggle).not.toBeNull();
    // Normal is the quiet state: secondary, no mark on the list.
    expect(toggle.getAttribute("data-sdl-state-toggle")).toBe("normal");
    expect(toggle.className).toContain("btn-secondary");
    toggle.click();
    expect(applySceneFilter).toHaveBeenCalledTimes(1);
    expect(applied("scene_state")).toEqual(["wanted"]);
  });

  it("shows the catalog-read error and retries", () => {
    mountPane();
    sessionState.viewState = "fatal";
    sessionState.loadError = "backend unavailable";
    renderUI(React.createElement(TabPane, null));

    const panel = container.querySelector(".ErrorMessage");
    expect(panel?.textContent).toContain("backend unavailable");
    (panel?.querySelector(".btn") as HTMLElement).click();
    expect(retryLoad).toHaveBeenCalled();
  });
});

describe("view handlers", () => {
  it("stores and returns the DOM-side callbacks", () => {
    const onCard = vi.fn();
    setTabHandlers({ onCard });
    expect(getTabHandlers().onCard).toBe(onCard);
  });
});
