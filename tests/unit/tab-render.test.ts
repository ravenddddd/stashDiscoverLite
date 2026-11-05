// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoxScene } from "@/api/box-types";
import type { StashBox } from "@/config/boxes";
import type { MissingSceneItem } from "@/features/tab/data/types";
import { sessionState } from "@/features/tab/state/session";
import { getTabCards } from "@/features/tab/state/tab-cards";
import { getTabControls } from "@/features/tab/state/tab-controls";
import { getTabFooter } from "@/features/tab/state/tab-footer";
import { getTabPanel } from "@/features/tab/state/tab-panel";
import { getTabTable } from "@/features/tab/state/tab-table";
import { getTabView } from "@/features/tab/state/tab-view";
import { renderTabContent } from "@/features/tab/ui/render";
import { TabPane, setTabPaneHandlers } from "@/features/tab/ui/tab-pane";
import { dpIgnore } from "@/stores/ignore";

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
// @ts-expect-error -- untyped on purpose
import { createRoot } from "react-dom/client";
// @ts-expect-error -- untyped on purpose
import { act } from "react-dom/test-utils";

const setWindowRelaxed = vi.fn();
const setIgnoredShown = vi.fn();
const retryLoad = vi.fn();
vi.mock("@/features/tab/actions", () => ({
  setWindowRelaxed: (...args: unknown[]) => setWindowRelaxed(...args),
  setIgnoredShown: (...args: unknown[]) => setIgnoredShown(...args),
  retryLoad: () => retryLoad(),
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

const renderSceneTable = vi.fn((container: Element) => {
  const table = document.createElement("table");
  const tbody = document.createElement("tbody");
  tbody.appendChild(document.createElement("tr"));
  table.appendChild(tbody);
  container.appendChild(table);
});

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
    loading: false,
    loadError: "",
    viewState: "",
    errorKind: "",
    loadInitiated: true,
    allBoxes: [],
    performerStashIds: [],
    boxStatus: {},
    boxFetched: {},
    droppedByWindow: 0,
    preferredFallback: false,
    preferredBoxLabel: "",
    cfgRecentDays: 180,
    cfgPreviewDays: 7,
    perPage: 40,
    currentPage: 1,
    sortDir: "DESC",
    displayMode: "grid",
    zoom: 1,
    searchQuery: "",
    showIgnored: false,
    windowRelaxed: false,
    queryBoxes: [],
    cachedMissing: [],
    allLoaded: false,
    loadingPage: false,
    findOpen: false,
  });
  setTabPaneHandlers({ renderSceneTable });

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
  it("shows the idle panel before anything is loaded", () => {
    mountPane();
    sessionState.loadInitiated = false;
    sessionState.viewState = "";

    renderTabContent();

    expect(getTabPanel()).toMatchObject({
      visible: true,
      kind: "idle",
      progress: true,
    });
    expect(getTabControls().visible).toBe(false);
  });

  it("lists the sources with their status while loading", () => {
    mountPane();
    sessionState.viewState = "loading";
    sessionState.queryBoxes = [BOX];
    sessionState.boxStatus = { [BOX.endpoint]: { ok: true, kind: "" } };
    sessionState.boxFetched = { [BOX.endpoint]: 12 };

    renderTabContent();

    const panel = getTabPanel();
    expect(panel.kind).toBe("loading");
    expect(panel.sources[0]).toMatchObject({ name: "StashDB", dotKind: "ok" });
  });

  it("publishes the toolbar, footer and cards for content", () => {
    mountPane();
    sessionState.viewState = "content";
    sessionState.allLoaded = true;
    sessionState.cachedMissing = [item({ id: "a" }), item({ id: "b" })];

    renderTabContent();

    expect(getTabControls()).toMatchObject({ visible: true, selecting: false });
    expect(getTabFooter()).toMatchObject({ visible: true, total: 2, page: 1 });
    expect(getTabCards().visible).toBe(true);
    expect(getTabCards().cards).toHaveLength(2);
    expect(getTabPanel().visible).toBe(false);
    expect(getTabTable().visible).toBe(false);
  });

  it("publishes the list page in list mode", () => {
    mountPane();
    sessionState.viewState = "content";
    sessionState.displayMode = "list";
    sessionState.allLoaded = true;
    sessionState.cachedMissing = [item({ id: "a" }), item({ id: "b" })];

    renderTabContent();

    expect(getTabTable()).toMatchObject({ visible: true });
    expect(getTabTable().items).toHaveLength(2);
    expect(getTabCards().visible).toBe(false);
  });

  it("distinguishes a search miss from everything being ignored", () => {
    mountPane();
    sessionState.viewState = "content";
    sessionState.searchQuery = "zzz";
    sessionState.cachedMissing = [item({ id: "a" })];

    renderTabContent();
    expect(getTabPanel().kind).toBe("no-match");

    const ignored = item({ id: "ignored" });
    dpIgnore.ignoreScene(
      ignored as unknown as Parameters<typeof dpIgnore.ignoreScene>[0]
    );
    sessionState.searchQuery = "";
    sessionState.cachedMissing = [ignored];

    renderTabContent();
    expect(getTabPanel().kind).toBe("ignored-hidden");
  });

  it("publishes an ignored performer and hides every surface", () => {
    mountPane();
    sessionState.viewState = "content";
    sessionState.cachedMissing = [item()];
    dpIgnore.ignorePerformer({
      endpoint: BOX.endpoint,
      stashId: "box-1",
      name: "Test",
    });
    sessionState.performerStashIds = [
      { endpoint: BOX.endpoint, stash_id: "box-1" },
    ];

    renderTabContent();

    expect(getTabView().ignoredHit).not.toBeNull();
    expect(getTabCards().visible).toBe(false);
    expect(getTabPanel().visible).toBe(false);
    expect(getTabControls().visible).toBe(false);
  });
});

describe("the pane", () => {
  it("renders the window and fallback chips and wires their buttons", () => {
    mountPane();
    sessionState.viewState = "content";
    sessionState.allLoaded = true;
    sessionState.windowRelaxed = true;
    sessionState.showIgnored = true;
    sessionState.preferredFallback = true;
    sessionState.preferredBoxLabel = "StashDB";
    sessionState.cachedMissing = [item()];
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    expect(container.textContent).toContain("Time window: unlimited");
    expect(container.textContent).toContain("Ignored: shown");
    expect(container.textContent).toContain("StashDB has no ID");

    const groups = container.querySelectorAll(".sdr-window-group");
    expect(groups).toHaveLength(2);
    (groups[0]?.querySelector(".sdr-btn") as HTMLElement).click();
    expect(setWindowRelaxed).toHaveBeenCalledWith(false);
  });

  it("names a partially failing source and retries", () => {
    mountPane();
    sessionState.viewState = "content";
    sessionState.allLoaded = true;
    sessionState.cachedMissing = [item()];
    sessionState.queryBoxes = [BOX];
    sessionState.boxStatus = {
      [BOX.endpoint]: { ok: false, kind: "network" },
    };
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    const notice = container.querySelector(".sdr-notice-bar");
    expect(notice?.textContent).toContain("StashDB failed");
    (notice?.querySelector(".sdr-btn") as HTMLElement).click();
    expect(retryLoad).toHaveBeenCalled();
  });

  it("renders the ignored-performer notice instead of the tab", () => {
    mountPane();
    dpIgnore.ignorePerformer({
      endpoint: BOX.endpoint,
      stashId: "box-1",
      name: "Test",
    });
    sessionState.performerStashIds = [
      { endpoint: BOX.endpoint, stash_id: "box-1" },
    ];
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    const paneNode = container.querySelector(".sdr-panel--warn");
    expect(paneNode?.textContent).toContain("ignored on Discover");
    expect(
      container.querySelector(".sdr-tabsel, .filtered-list-toolbar")
    ).toBeNull();
  });

  it("asks the DOM renderer for the list table", () => {
    mountPane();
    sessionState.viewState = "content";
    sessionState.displayMode = "list";
    sessionState.allLoaded = true;
    sessionState.cachedMissing = [item({ id: "a" })];
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    expect(renderSceneTable).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".sdr-table-host table")).not.toBeNull();
  });

  it("shows the find block when it is open", () => {
    mountPane();
    sessionState.viewState = "content";
    sessionState.allLoaded = true;
    sessionState.cachedMissing = [item()];
    sessionState.windowRelaxed = true;
    sessionState.findOpen = true;
    renderTabContent();
    renderUI(React.createElement(TabPane, null));

    expect(container.querySelector(".sdr-find")).not.toBeNull();
  });
});
