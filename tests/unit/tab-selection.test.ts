// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bindSelection,
  buildSelectionBar,
  selectionAll,
  selectionCount,
  selectionEnter,
  selectionIgnore,
  selectionImport,
  selectionPaint,
  selectionState,
  selectionToggle,
  setSelectionHandlers,
} from "../../src/features/tab/selection";
import { dpIgnore } from "../../src/stores/ignore";

// The import flow's only network call is the owned-code preflight.
const callGQL = vi.fn();
vi.mock("../../src/api/stash", () => ({
  callGQL: (...args: unknown[]) => callGQL(...args),
}));

interface TestItem {
  endpoint: string;
  scene: { id: string; code?: string };
}

function item(id: string): TestItem {
  return {
    endpoint: "https://stashdb.org/graphql",
    scene: { id, code: id.toUpperCase() },
  };
}

type CardElement = HTMLDivElement & { __sdrItem?: unknown };

/** A pane with one native card per item, the way the React grid renders them. */
function mountPane(items: TestItem[]): HTMLElement {
  const pane = document.createElement("div");
  pane.className = "sdr-tab-pane";
  for (const entry of items) {
    const card = document.createElement("div") as CardElement;
    card.className = "sdr-scene-card";
    card.__sdrItem = entry;
    pane.appendChild(card);
  }
  document.body.appendChild(pane);
  return pane;
}

const render = vi.fn();
const toast = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
  localStorage.clear();
  dpIgnore.reload();
  selectionState.on = false;
  selectionState.keys = {};
  selectionState.items = [];
  selectionState.busy = false;
  selectionState.prog = "";
  setSelectionHandlers({
    render,
    loadMissing: vi.fn(),
    planImport: () => Promise.resolve({}),
    submitImport: () => Promise.resolve({}),
    pickPrefs: () => ({}),
    importSummary: () => "",
    notice: vi.fn(),
    toast,
  });
});

function cards(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".sdr-scene-card"));
}

type Handlers = Parameters<typeof setSelectionHandlers>[0];

function useHandlers(overrides: Partial<Handlers>): void {
  setSelectionHandlers({
    render,
    loadMissing: vi.fn(),
    planImport: () => Promise.resolve({}),
    submitImport: () => Promise.resolve({}),
    pickPrefs: () => ({ format: "mp4" }),
    importSummary: () => "SUMMARY",
    notice: vi.fn(),
    toast,
    ...overrides,
  });
}

/** The flow waits 150ms between items; make room for preflight + two items. */
async function finishImport(): Promise<void> {
  for (let index = 0; index < 6; index++) {
    await vi.advanceTimersByTimeAsync(200);
  }
}

describe("selection state", () => {
  it("toggles an item and paints its card", () => {
    mountPane([item("a"), item("b")]);
    selectionToggle(item("a"));
    expect(selectionState.items).toHaveLength(1);
    expect(cards()[0]?.classList.contains("is-sel")).toBe(true);
    expect(cards()[1]?.classList.contains("is-sel")).toBe(false);

    selectionToggle(item("a"));
    expect(selectionState.items).toHaveLength(0);
    expect(cards()[0]?.classList.contains("is-sel")).toBe(false);
  });

  it("leaves selection mode when the last item is cleared", () => {
    mountPane([item("a")]);
    selectionEnter();
    expect(selectionState.on).toBe(true);
    selectionToggle(item("a"));
    selectionToggle(item("a"));
    expect(selectionState.on).toBe(false);
    expect(selectionState.items).toHaveLength(0);
    expect(render).toHaveBeenCalled();
  });

  it("selects the page as a unit and keeps other pages' picks", () => {
    mountPane([item("a"), item("b")]);
    const other = item("z");
    selectionState.items = [other];
    selectionState.keys = { "https://stashdb.org/graphql:z": 1 };
    selectionState.on = true;

    selectionAll();
    expect(selectionState.items.map((entry) => entry.scene.id)).toEqual([
      "z",
      "a",
      "b",
    ]);

    selectionAll();
    expect(selectionState.items.map((entry) => entry.scene.id)).toEqual(["z"]);
  });

  it("counts selections and enables the actions", () => {
    const pane = mountPane([item("a"), item("b")]);
    pane.innerHTML +=
      '<span class="sdr-tabsel-count"></span>' +
      '<button class="sdr-tabsel-ignore"></button>' +
      '<button class="sdr-tabsel-import"></button>' +
      '<button class="sdr-tabsel-all"></button>';

    selectionToggle(item("a"));
    selectionCount();

    const count = pane.querySelector<HTMLElement>(".sdr-tabsel-count");
    expect(count?.textContent).toBe("1");
    expect(count?.title).toContain("1 selected");
    expect(
      pane.querySelector<HTMLButtonElement>(".sdr-tabsel-ignore")?.disabled
    ).toBe(false);
    expect(
      pane.querySelector<HTMLButtonElement>(".sdr-tabsel-import")?.disabled
    ).toBe(false);
    expect(pane.querySelector(".sdr-tabsel-all")?.innerHTML).toContain("<rect");
  });
});

describe("the selection bar", () => {
  it("builds one control group plus ignore and add", () => {
    const bar = buildSelectionBar();
    expect(bar.className).toBe("sdr-tabsel");
    expect(bar.querySelectorAll(".btn-group > *")).toHaveLength(3);
    expect(bar.querySelector(".sdr-tabsel-x")).not.toBeNull();
    expect(bar.querySelector(".sdr-tabsel-all")).not.toBeNull();
    expect(bar.querySelector(".sdr-tabsel-ignore")?.textContent).toBe("Ignore");
    expect(bar.querySelector(".sdr-tabsel-import")?.textContent).toBe("Add");
  });
});

describe("clicking cards while selecting", () => {
  it("toggles the item and stops the card's own handler", () => {
    const pane = mountPane([item("a")]);
    const inner = vi.fn();
    pane.querySelector(".sdr-scene-card")?.addEventListener("click", inner);
    bindSelection(pane);
    selectionState.on = true;

    cards()[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(selectionState.items).toHaveLength(1);
    expect(inner).not.toHaveBeenCalled();
  });

  it("does nothing when selection mode is off", () => {
    const pane = mountPane([item("a")]);
    bindSelection(pane);
    cards()[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(selectionState.items).toHaveLength(0);
  });
});

describe("batch ignore", () => {
  it("skips items that are already ignored and says so", () => {
    const entry = item("a");
    dpIgnore.ignoreScene(entry);
    mountPane([entry]);

    selectionState.on = true;
    selectionToggle(entry);
    selectionIgnore();

    expect(selectionState.items).toHaveLength(0);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0]?.[0]).toContain("already ignored");
    // The existing record is untouched.
    expect(dpIgnore.scenes()).toHaveProperty("https://stashdb.org/graphql:a");
  });

  it("ignores new items and offers an undo that rescans", () => {
    mountPane([item("a")]);
    selectionState.on = true;
    selectionToggle(item("a"));
    selectionIgnore();

    expect(dpIgnore.scenes()).toHaveProperty("https://stashdb.org/graphql:a");
    const options = toast.mock.calls[0]?.[1] as {
      actionText?: string;
      onAction?: () => void;
    };
    expect(options.actionText).toBe("Undo");
    options.onAction?.();
    expect(dpIgnore.scenes()).not.toHaveProperty(
      "https://stashdb.org/graphql:a"
    );
  });
});

describe("painting", () => {
  it("adds the legacy selbox only to table rows", () => {
    const table = document.createElement("table");
    table.className = "sdr-scene-table";
    const tbody = document.createElement("tbody");
    const row = document.createElement("tr") as HTMLTableRowElement & {
      __sdrItem?: unknown;
    };
    row.__sdrItem = item("r");
    const cell = document.createElement("td");
    row.appendChild(cell);
    tbody.appendChild(row);
    table.appendChild(tbody);
    const pane = document.createElement("div");
    pane.className = "sdr-tab-pane";
    pane.appendChild(table);
    document.body.appendChild(pane);

    selectionState.items = [item("r")];
    selectionState.keys = { "https://stashdb.org/graphql:r": 1 };
    selectionPaint();

    expect(row.classList.contains("is-sel")).toBe(true);
    expect(cell.querySelector(".sdr-dp-selbox")?.innerHTML).toContain("<path");
  });
});

describe("batch import", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("skips codes the library already owns and submits the rest", async () => {
    vi.useFakeTimers();
    callGQL.mockResolvedValue({
      findScenes: { scenes: [{ code: "B" }, { code: null }] },
    });
    const planImport = vi.fn((entry: unknown, scene: unknown) =>
      Promise.resolve({ entry, scene })
    );
    const submitImport = vi.fn(() => Promise.resolve({}));
    useHandlers({ planImport, submitImport });

    selectionState.on = true;
    selectionState.items = [item("a"), item("b")];
    selectionImport();

    await finishImport();

    expect(planImport).toHaveBeenCalledTimes(1);
    expect(planImport.mock.calls[0]?.[0]).toMatchObject({
      scene: { id: "a" },
    });
    expect(submitImport).toHaveBeenCalledWith(
      expect.objectContaining({ scene: { id: "a", code: "A" } }),
      { format: "mp4" }
    );
    expect(selectionState.busy).toBe(false);
    expect(selectionState.on).toBe(false);
    expect(selectionState.items).toHaveLength(0);
    expect(toast).toHaveBeenCalledWith("", {
      html: "SUMMARY",
      title: "",
      duration: 6000,
    });
  });

  it("still imports when the preflight fails", async () => {
    vi.useFakeTimers();
    callGQL.mockRejectedValue(new Error("offline"));
    const planImport = vi.fn(() => Promise.resolve({}));
    useHandlers({ planImport });

    selectionState.items = [item("a")];
    selectionImport();
    await finishImport();

    expect(planImport).toHaveBeenCalledTimes(1);
  });

  it("keeps failures selected for a retry", async () => {
    vi.useFakeTimers();
    callGQL.mockResolvedValue({ findScenes: { scenes: [] } });
    useHandlers({
      planImport: () => Promise.reject(new Error("boom")),
    });

    selectionState.on = true;
    selectionState.items = [item("a")];
    selectionImport();
    await finishImport();

    expect(selectionState.busy).toBe(false);
    expect(selectionState.on).toBe(true);
    expect(selectionState.items.map((entry) => entry.scene.id)).toEqual(["a"]);
    expect(selectionState.keys).toHaveProperty("https://stashdb.org/graphql:a");
    expect(toast).toHaveBeenCalledWith("", {
      html: "SUMMARY",
      title: "boom",
      duration: 6000,
    });
  });
});
