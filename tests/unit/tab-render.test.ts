// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoxScene } from "@/api/box-types";
import type { StashBox } from "@/config/boxes";
import type { MissingSceneItem } from "@/features/tab/data/types";
import { sessionState } from "@/features/tab/state/session";
import {
  getTabView,
  getTabViewHandlers,
  setTabViewHandlers,
} from "@/features/tab/state/tab-view";
import { renderTabContent } from "@/features/tab/ui/render";
import { TabPane } from "@/features/tab/ui/tab-pane";
import { dpIgnore } from "@/stores/ignore";

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
// @ts-expect-error -- untyped on purpose
import { createRoot } from "react-dom/client";
// @ts-expect-error -- untyped on purpose
import { act } from "react-dom/test-utils";

const setIgnoredShown = vi.fn();
const retryLoad = vi.fn();
const setSearchQuery = vi.fn();
const setZoom = vi.fn();
vi.mock("@/features/tab/actions", () => ({
  setIgnoredShown: (...args: unknown[]) => setIgnoredShown(...args),
  retryLoad: () => retryLoad(),
  setSearchQuery: (...args: unknown[]) => setSearchQuery(...args),
  setZoom: (...args: unknown[]) => setZoom(...args),
}));

vi.mock("@/features/tab/data/paging", () => ({
  goToPage: vi.fn(),
  changeSort: vi.fn(),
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

function item(overrides: Partial<BoxScene> = {}): MissingSceneItem {
  return {
    box: BOX,
    boxName: "StashDB",
    endpoint: BOX.endpoint,
    scene: scene(overrides),
    images: [],
  };
}

type Root = { render(node: unknown): void; unmount(): void };
let container: HTMLElement;
let root: Root;

function renderUI(element: unknown): void {
  act(() => {
    root.render(element);
  });
}

function mountPane(): void {
  const pane = document.createElement("div");
  pane.className = "sdr-tab-pane";
  document.body.appendChild(pane);
}

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
  localStorage.clear();
  dpIgnore.reload();
  Object.assign(sessionState, {
    performerId: "1",
    performerName: "",
    entityType: "performer",
    loadError: "",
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
    showIgnored: false,
    windowRelaxed: false,
    queryBoxes: [],
    cachedMissing: [],
    allLoaded: true,
    findOpen: false,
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

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
});

describe("publishing", () => {
  it("publishes the toolbar, footer and cards for content", () => {
    mountPane();
    sessionState.cachedMissing = [item({ id: "a" }), item({ id: "b" })];

    renderTabContent();

    expect(getTabView().toolbar).toMatchObject({
      visible: true,
      selecting: false,
    });
    expect(getTabView().footer).toMatchObject({
      visible: true,
      total: 2,
      page: 1,
    });
    expect(getTabView().cards.visible).toBe(true);
    expect(getTabView().cards.cards).toHaveLength(2);
  });

  it("shows an empty catalog like native: 0-0 of 0, empty grid", () => {
    mountPane();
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
});

describe("the pane", () => {
  it("renders the native empty state", () => {
    mountPane();
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    expect(container.querySelector(".filtered-list-toolbar")).not.toBeNull();
    expect(container.querySelector(".paginationIndex")?.textContent).toContain(
      "0-0 of 0"
    );
    expect(container.querySelectorAll(".scene-card")).toHaveLength(0);
  });

  it("shows the catalog-read error and retries", () => {
    mountPane();
    sessionState.viewState = "fatal";
    sessionState.loadError = "backend unavailable";
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    const notice = container.querySelector(".sdr-notice-bar");
    expect(notice?.textContent).toContain("backend unavailable");
    (notice?.querySelector(".sdr-btn") as HTMLElement).click();
    expect(retryLoad).toHaveBeenCalled();
  });

  it("offers a way back when scenes are hidden by the ignore list", () => {
    mountPane();
    const ignored = item({ id: "ignored" });
    dpIgnore.ignoreScene(
      ignored as unknown as Parameters<typeof dpIgnore.ignoreScene>[0]
    );
    sessionState.cachedMissing = [ignored];
    sessionState.showIgnored = false;
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    const strip = container.querySelector(".sdr-window-row");
    expect(strip?.textContent).toContain("1 ignored");
    (strip?.querySelector(".sdr-btn") as HTMLElement).click();
    expect(setIgnoredShown).toHaveBeenCalledWith(true);
  });
});

describe("view handlers", () => {
  it("stores and returns the DOM-side callbacks", () => {
    const onCard = vi.fn();
    setTabViewHandlers({ onCard });
    expect(getTabViewHandlers().onCard).toBe(onCard);
  });
});
