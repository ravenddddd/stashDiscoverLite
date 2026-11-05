// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MissingSceneItem } from "@/features/tab/data/types";
import type { BoxScene } from "@/api/box-types";
import type { StashBox } from "@/config/boxes";
import { sessionState } from "@/features/tab/state/session";
import { getTabCards } from "@/features/tab/state/tab-cards";
import { getTabControls } from "@/features/tab/state/tab-controls";
import { getTabFooter } from "@/features/tab/state/tab-footer";
import { getTabPanel } from "@/features/tab/state/tab-panel";
import { makeChip, makePanelBtn } from "@/features/tab/ui/bits";
import {
  renderTabContent,
  setTabRenderHandlers,
} from "@/features/tab/ui/render";
import { dpIgnore } from "@/stores/ignore";

vi.mock("@/stores/server-store", () => ({
  whenStoreReady: () => Promise.resolve(),
  storeBridge: {},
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

const mountFindBlock = vi.fn();
const mountIgnoredPerformerPane = vi.fn((container: Element) => {
  const pane = document.createElement("div");
  pane.className = "ignored-pane";
  container.appendChild(pane);
});
const mountFindEntry = vi.fn();
const setWindowRelaxed = vi.fn();
const setIgnoredShown = vi.fn();
const retryLoad = vi.fn();
const buildSceneTable = vi.fn(() => {
  const table = document.createElement("table");
  table.className = "sdr-scene-table";
  const tbody = document.createElement("tbody");
  for (let index = 0; index < 2; index++) {
    const row = document.createElement("tr");
    row.appendChild(document.createElement("td"));
    tbody.appendChild(row);
  }
  table.appendChild(tbody);
  return table;
});
let ignoredHit: unknown = null;
let findVisible = false;

function mountPane(): HTMLElement {
  const pane = document.createElement("div");
  pane.className = "sdr-tab-pane";
  document.body.appendChild(pane);
  return pane;
}

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
  localStorage.clear();
  dpIgnore.reload();
  ignoredHit = null;
  findVisible = false;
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
  setTabRenderHandlers({
    ignoredPerformerHit: () => ignoredHit,
    mountIgnoredPerformerPane,
    mountFindBlock,
    mountFindEntry,
    findEntryVisible: () => findVisible,
    buildSceneTable,
    setWindowRelaxed,
    setIgnoredShown,
    retryLoad,
  });
});

describe("bits", () => {
  it("builds chips and panel buttons with the native classes", () => {
    const chip = makeChip("hello", "warn");
    expect(chip.className).toBe("sdr-chip sdr-chip--warn");
    expect(chip.textContent).toBe("hello");

    const button = makePanelBtn("Retry", "primary", "sm");
    expect(button.type).toBe("button");
    expect(button.className).toBe("sdr-btn sdr-btn-sm sdr-btn-primary");
  });
});

describe("non-content states", () => {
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

  it("shows the ignored performer pane and stops", () => {
    const pane = mountPane();
    ignoredHit = { name: "Ignored" };

    renderTabContent();

    expect(mountIgnoredPerformerPane).toHaveBeenCalledWith(
      expect.any(Element),
      ignoredHit
    );
    expect(pane.querySelector(".ignored-pane")).not.toBeNull();
    expect(getTabFooter().visible).toBe(false);
  });
});

describe("content", () => {
  it("publishes the toolbar, footer and cards", () => {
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
  });

  it("renders the legacy table in list mode", () => {
    mountPane();
    sessionState.viewState = "content";
    sessionState.displayMode = "list";
    sessionState.allLoaded = true;
    sessionState.cachedMissing = [item({ id: "a" }), item({ id: "b" })];

    renderTabContent();

    expect(buildSceneTable).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll(".sdr-scene-table tbody tr")).toHaveLength(
      2
    );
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

  it("renders the window and fallback chips and wires their buttons", () => {
    const pane = mountPane();
    sessionState.viewState = "content";
    sessionState.allLoaded = true;
    sessionState.windowRelaxed = true;
    sessionState.showIgnored = true;
    sessionState.preferredFallback = true;
    sessionState.preferredBoxLabel = "StashDB";
    sessionState.findOpen = true;
    sessionState.cachedMissing = [item()];
    findVisible = true;

    renderTabContent();

    const row = pane.querySelector(".sdr-window-row");
    expect(row?.querySelectorAll(".sdr-window-group")).toHaveLength(2);
    expect(row?.textContent).toContain("Time window: unlimited");
    expect(row?.textContent).toContain("Ignored: shown");
    expect(row?.textContent).toContain("StashDB has no ID");
    expect(mountFindBlock).toHaveBeenCalled();
    expect(mountFindEntry).toHaveBeenCalledWith(
      expect.any(Element),
      "sm",
      "secondary"
    );

    (row?.querySelector(".sdr-window-group .sdr-btn") as HTMLElement).click();
    expect(setWindowRelaxed).toHaveBeenCalledWith(false);
  });

  it("names a partially failing source and retries", () => {
    const pane = mountPane();
    sessionState.viewState = "content";
    sessionState.allLoaded = true;
    sessionState.cachedMissing = [item()];
    sessionState.queryBoxes = [BOX];
    sessionState.boxStatus = {
      [BOX.endpoint]: { ok: false, kind: "network" },
    };

    renderTabContent();

    const notice = pane.querySelector(".sdr-notice-bar");
    expect(notice?.textContent).toContain("StashDB failed");
    expect(notice?.textContent).toContain("incomplete");
    (notice?.querySelector(".sdr-btn") as HTMLElement).click();
    expect(retryLoad).toHaveBeenCalled();
  });
});
