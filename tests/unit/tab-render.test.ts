// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoxScene } from "@/api/box-types";
import type { StashBox } from "@/data/source-rows";
import type { EntityWorkItem } from "@/data/entity-works";
import { sessionState } from "@/features/tab/state/session";
import { t } from "@/lib/i18n";
import {
  getTabView,
  getTabViewHandlers,
  setTabViewHandlers,
} from "@/features/tab/state/tab-view";
import { renderTabContent } from "@/features/tab/ui/render";
import { TabPane } from "@/features/tab/ui/tab-pane";
const decisionState = vi.hoisted(() => ({ ignored: new Set<string>() }));

vi.mock("../../src/stores/decisions", () => ({
  kindOf: (endpoint: string, id: string) =>
    decisionState.ignored.has(`${endpoint}:${id}`.toLowerCase())
      ? "ignored"
      : null,
  isIgnored: (endpoint: string, id: string) =>
    decisionState.ignored.has(`${endpoint}:${id}`.toLowerCase()),
  isWanted: () => false,
  markedAt: () => 0,
  keysOf: () => [...decisionState.ignored],
  set: async (_kind: string, endpoint: string, id: string) => {
    const key = `${endpoint}:${id}`.toLowerCase();
    decisionState.ignored.add(key);
    return { ok: true, key };
  },
  clear: async (_kind: string, endpoint: string, id: string) => {
    const key = `${endpoint}:${id}`.toLowerCase();
    decisionState.ignored.delete(key);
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

const setSceneState = vi.fn();
const retryLoad = vi.fn();
const setReleasedOnly = vi.fn();
const setCacheOnly = vi.fn();
const setIncludeOwned = vi.fn();
vi.mock("@/features/tab/controller", () => ({
  setSceneState: (...args: unknown[]) => setSceneState(...args),
  retryLoad: () => retryLoad(),
  setReleasedOnly: (...args: unknown[]) => setReleasedOnly(...args),
  setCacheOnly: (...args: unknown[]) => setCacheOnly(...args),
  setIncludeOwned: (...args: unknown[]) => setIncludeOwned(...args),
  setSearchQuery: vi.fn(),
  setZoom: vi.fn(),
  goToPage: vi.fn(),
  setSort: vi.fn(),
  changePerPage: vi.fn(),
}));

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
    images: [],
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
  decisionState.ignored.clear();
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
    preferredBoxLabel: "",
    perPage: 40,
    currentPage: 1,
    sortDir: "DESC",
    zoom: 1,
    searchQuery: "",
    sceneState: "normal",
    cacheOnly: false,
    sortKey: "date",
    windowRelaxed: false,
    queryBoxes: [],
    cachedMissing: [],
    findOpen: false,
    tabStoredWhole: false,
    tabStored: 0,
    tabTotal: 0,
    tabOwned: 0,
    tabOwnedKnown: true,
    tabCeiling: null,
    tabFetchedAt: 0,
    filteredCount: 0,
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

describe("publishing", () => {
  it("publishes the toolbar, footer and cards for content", () => {
    mountPane();
    sessionState.tabStoredWhole = true;
    sessionState.filteredCount = 2;
    sessionState.cachedMissing = [item({ id: "a" }), item({ id: "b" })];

    renderTabContent();

    expect(getTabView().toolbar).toMatchObject({ visible: true });
    expect(getTabView().footer).toMatchObject({
      visible: true,
      total: 2,
      page: 1,
    });
    expect(getTabView().cards.visible).toBe(true);
    expect(getTabView().cards.cards).toHaveLength(2);
  });

  it("keeps the last page reachable when the source count lags", () => {
    // Sync wrote twenty rows the cached source count does not know about yet;
    // the pager must not stop short of what the store can already serve.
    mountPane();
    sessionState.tabStoredWhole = false;
    sessionState.tabTotal = 1000;
    sessionState.tabOwned = 0;
    sessionState.filteredCount = 1020;

    renderTabContent();

    expect(getTabView().footer.total).toBe(1020);
  });

  it("names the cache and the confirmation under the index", () => {
    mountPane();
    sessionState.tabStoredWhole = false;
    sessionState.tabStored = 200;
    sessionState.filteredCount = 198;
    sessionState.tabTotal = 210;
    sessionState.tabOwned = 10;
    sessionState.tabFetchedAt = Date.now() - 3_600_000;

    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    const status = container.querySelector(".sdl-toolbar-status");
    expect(status?.textContent).toContain("198 fetched");
    expect(status?.textContent).toContain("refreshed 1 hour ago");
  });

  it("publishes what the list has cached and when it was confirmed", () => {
    mountPane();
    sessionState.tabStoredWhole = false;
    sessionState.tabStored = 200;
    sessionState.filteredCount = 198;
    sessionState.tabTotal = 210;
    sessionState.tabOwned = 10;
    sessionState.tabFetchedAt = 1_700_000_000_000;

    renderTabContent();

    expect(getTabView().footer).toMatchObject({
      cached: 198,
      complete: false,
      confirmedAt: 1_700_000_000_000,
    });
  });

  it("shows an empty catalog like native: 0-0 of 0, empty grid", () => {
    mountPane();
    sessionState.tabStoredWhole = true;
    sessionState.cachedMissing = [];

    renderTabContent();

    expect(getTabView().toolbar.visible).toBe(true);
    expect(getTabView().footer).toMatchObject({ visible: true, total: 0 });
    expect(getTabView().cards).toMatchObject({ visible: true, cards: [] });
    expect(getTabView().errorText).toBe("");
  });

  it("publishes the catalog-read error as a notice", () => {
    mountPane();
    sessionState.viewState = "fatal";
    sessionState.loadError = "backend unavailable";

    renderTabContent();

    expect(getTabView().errorText).toBe("backend unavailable");
    expect(getTabView().footer.visible).toBe(true);
  });

  it("explains an entity with no stash-box link", () => {
    mountPane();
    sessionState.viewState = "";
    sessionState.entityLinks = 0;
    sessionState.queryBoxes = [];

    renderTabContent();

    expect(getTabView().sourceNotice).toBe(t("tab.source.noLink"));
    expect(getTabView().sourceNoticeHint).toBe(t("tab.source.noLinkHint"));
    renderUI(React.createElement(TabPane, null));

    const note = container.querySelector(".sdl-source-hint");
    expect(note?.querySelector("h4")?.textContent).toBe(t("tab.source.noLink"));
    expect(note?.querySelector("p")?.textContent).toBe(
      t("tab.source.noLinkHint")
    );
    // The action opens Stash's own edit panel, where the link is added.
    expect(note?.querySelector("button")?.textContent).toBe(
      t("tab.source.edit")
    );
    // Nothing here describes a result set: no toolbar, index or grid.
    expect(container.querySelector(".filtered-list-toolbar")).toBeNull();
    expect(container.querySelector(".paginationIndex")).toBeNull();
    expect(container.querySelector(".sdl-card-grid")).toBeNull();
  });

  it("explains links that no enabled source carries", () => {
    mountPane();
    sessionState.viewState = "";
    sessionState.entityLinks = 1;
    sessionState.queryBoxes = [];

    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    expect(getTabView().sourceNotice).toBe(t("tab.source.notEnabled"));
    expect(getTabView().sourceNoticeHint).toBe(t("tab.source.notEnabledHint"));
    // The action is the plugin's settings view, where a source is enabled.
    const action = container.querySelector(".sdl-source-hint a");
    expect(action?.getAttribute("href")).toContain(
      "/plugins/stashDiscoverLite/settings"
    );
    expect(action?.textContent).toBe(t("tab.source.openSettings"));
  });

  it("says nothing about a catalogue that is simply empty", () => {
    mountPane();
    sessionState.tabStoredWhole = true;
    sessionState.cachedMissing = [];
    sessionState.viewState = "empty";
    sessionState.entityLinks = 1;

    renderTabContent();

    expect(getTabView().sourceNotice).toBe("");
  });
});

describe("the pane", () => {
  it("renders the native empty state", () => {
    mountPane();
    sessionState.tabStoredWhole = true;
    sessionState.cachedMissing = [];
    renderTabContent();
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

  it("publishes how far a jump may go from the rows the read answered", () => {
    mountPane();
    // 10000 scenes on the source, 40 a page. The read matched 2000 missing
    // rows; the entity also has 4000 rows stored for it, but the owned ones
    // are not rows of this list and must not widen the jump.
    sessionState.tabStoredWhole = false;
    sessionState.tabTotal = 10000;
    sessionState.tabOwned = 0;
    sessionState.tabStored = 4000;
    sessionState.filteredCount = 2000;
    sessionState.perPage = 40;
    renderTabContent();

    expect(getTabView().footer.knownPages).toBe(50);
    // A jump stops at the loaded edge; "next" still walks past it.
  });

  it("lets the search read the store while the filmography is paged", () => {
    mountPane();
    sessionState.tabStoredWhole = false;
    sessionState.cachedMissing = [];
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    // A source has no search, so a query reads stored rows instead of waiting
    // for the whole filmography.
    const input = container.querySelector(
      ".filtered-list-toolbar > .search-term-input .clearable-text-field"
    );
    expect(input?.hasAttribute("disabled")).toBe(false);

    sessionState.searchQuery = "abc";
    renderTabContent();
    renderUI(React.createElement(TabPane, null));
    const toggle = container.querySelector(
      "[data-sdl-cache-toggle]"
    ) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute("aria-label")).toBe(
      "Search needs stored rows: this list reads the cache"
    );
    sessionState.searchQuery = "";
  });

  it("shows Stash's loading panel in place of the grid while a page is read", () => {
    mountPane();
    sessionState.tabStoredWhole = true;
    sessionState.cachedMissing = Array.from({ length: 80 }, (_, index) =>
      item({ id: `s${index}` })
    );
    sessionState.pageLoading = true;
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    // Native's `PagedList` swaps its content for `LoadingIndicator`, and the
    // result index goes with it.
    expect(container.querySelector(".LoadingIndicator")).not.toBeNull();
    expect(container.querySelector(".sdl-card-grid")).toBeNull();
    expect(container.querySelector(".paginationIndex")).toBeNull();
    expect(container.querySelectorAll(".scene-card")).toHaveLength(0);
  });

  it("toggles released-only from the toolbar", () => {
    mountPane();
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    const toggle = container.querySelector(
      "[data-sdl-released-toggle]"
    ) as HTMLElement;
    expect(toggle).not.toBeNull();
    // On by default: the button is pressed and asks for the filter to open.
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    toggle.click();
    expect(setReleasedOnly).toHaveBeenCalledWith(false);
  });

  it("toggles the library half from the toolbar", () => {
    mountPane();
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    const toggle = container.querySelector(
      "[data-sdl-owned-toggle]"
    ) as HTMLElement;
    expect(toggle).not.toBeNull();
    // The missing half by default: owned rows are out.
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    toggle.click();
    expect(setIncludeOwned).toHaveBeenCalledWith(true);
  });

  it("toggles cache-only from the toolbar", () => {
    mountPane();
    sessionState.cacheOnly = false;
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    const toggle = container.querySelector(
      "[data-sdl-cache-toggle]"
    ) as HTMLElement;
    expect(toggle).not.toBeNull();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    toggle.click();
    expect(setCacheOnly).toHaveBeenCalledWith(true);
  });

  it("locks the cache toggle once the whole list is stored", () => {
    // A complete filmography is read from the store; there is no source
    // answer to switch to, so the button states that.
    mountPane();
    sessionState.tabStoredWhole = true;
    sessionState.cachedMissing = [item({ id: "a" })];
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    const toggle = container.querySelector(
      "[data-sdl-cache-toggle]"
    ) as HTMLButtonElement;
    expect(toggle).not.toBeNull();
    expect(toggle.disabled).toBe(true);
    expect(toggle.className).toContain("btn-primary");
    // The reason is the stored list, not a cache-only pick the reader made.
    expect(toggle.getAttribute("aria-label")).toBe(
      "Stored whole: this list no longer reads the source"
    );
  });

  it("cycles the tri-state scene filter from the toolbar", () => {
    mountPane();
    sessionState.sceneState = "normal";
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    const toggle = container.querySelector(
      "[data-sdl-state-toggle]"
    ) as HTMLElement;
    expect(toggle).not.toBeNull();
    // Normal is the quiet state: secondary, no mark on the list.
    expect(toggle.getAttribute("data-sdl-state-toggle")).toBe("normal");
    expect(toggle.className).toContain("btn-secondary");
    toggle.click();
    expect(setSceneState).toHaveBeenCalledWith("wanted");
  });

  it("hides the state button when no state filter applies", () => {
    mountPane();
    sessionState.sceneState = null;
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    expect(container.querySelector("[data-sdl-state-toggle]")).toBeNull();
  });

  it("shows the catalog-read error and retries", () => {
    mountPane();
    sessionState.viewState = "fatal";
    sessionState.loadError = "backend unavailable";
    renderTabContent();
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
    setTabViewHandlers({ onCard });
    expect(getTabViewHandlers().onCard).toBe(onCard);
  });
});
