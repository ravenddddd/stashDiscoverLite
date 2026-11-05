// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  bindSelection,
  getSelectionRevision,
  selectionAll,
  selectionBarModel,
  selectionEnter,
  selectionIgnore,
  selectionPaint,
  selectionState,
  selectionToggle,
  setSelectionHandlers,
  subscribeSelection,
} from "@/features/tab/selection";
import {
  type CardEntry,
  getTabView,
  publishTabView,
} from "@/features/tab/state/tab-view";
import { dpIgnore } from "@/stores/ignore";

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
  publishTabView({
    cards: { visible: false, cards: [], zoom: 1, revision: 0 },
  });
  setSelectionHandlers({
    render,
    loadMissing: vi.fn(),
    notice: vi.fn(),
    toast,
  });
});

function cards(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".sdr-scene-card"));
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

  it("publishes what the bar renders", () => {
    publishTabView({
      cards: {
        visible: true,
        cards: [{ key: "a" }, { key: "b" }] as unknown as CardEntry[],
        zoom: 1,
        revision: 1,
      },
    });
    const page = [item("a"), item("b")];
    mountPane(page);

    selectionToggle(page[0] as TestItem);

    expect(selectionBarModel()).toMatchObject({
      count: 1,
      pageCount: 2,
      allOn: false,
      busy: false,
    });

    selectionAll();
    expect(selectionBarModel()).toMatchObject({ count: 2, allOn: true });
    expect(getTabView().cards.visible).toBe(true);
  });

  it("notifies subscribers on every pick", () => {
    publishTabView({
      cards: { visible: true, cards: [], zoom: 1, revision: 1 },
    });
    mountPane([item("a")]);
    const listener = vi.fn();
    const unsubscribe = subscribeSelection(listener);
    const before = getSelectionRevision();

    selectionToggle(item("a"));
    expect(listener).toHaveBeenCalled();
    expect(getSelectionRevision()).toBeGreaterThan(before);

    unsubscribe();
    selectionToggle(item("a"));
    expect(listener).toHaveBeenCalledTimes(1);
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

describe("without a pane", () => {
  it("returns no page items and paints nothing", () => {
    selectionState.items = [];
    expect(selectionBarModel().pageCount).toBe(0);
    selectionPaint();
    expect(document.querySelector(".sdr-dp-selbox")).toBeNull();
  });
});

describe("ignore failures", () => {
  it("reports a storage failure instead of offering undo", () => {
    const broken = { endpoint: "", scene: { id: "" } };
    selectionState.on = true;
    selectionState.items = [broken];
    selectionIgnore();

    expect(toast).not.toHaveBeenCalled();
    expect(selectionState.on).toBe(false);
  });

  it("skips cards without an item while painting", () => {
    const pane = document.createElement("div");
    pane.className = "sdr-tab-pane";
    const card = document.createElement("div");
    card.className = "sdr-scene-card";
    pane.appendChild(card);
    document.body.appendChild(pane);

    selectionPaint();
    expect(card.classList.contains("is-sel")).toBe(false);
  });
});
