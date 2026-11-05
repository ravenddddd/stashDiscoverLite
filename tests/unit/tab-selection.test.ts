// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getSelectionRevision,
  selectionAll,
  selectionBarModel,
  selectionEnter,
  selectionIgnore,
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

/** The page the grid would show; selection reads it from the view store. */
function publishPage(items: TestItem[], visible = true): void {
  publishTabView({
    cards: {
      visible,
      cards: items.map((entry) => ({
        key: `${entry.endpoint}:${entry.scene.id}`,
        item: entry,
        selected: false,
      })) as unknown as CardEntry[],
      zoom: 1,
      revision: 1,
    },
  });
}

const render = vi.fn();
const toast = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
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

describe("selection state", () => {
  it("toggles an item", () => {
    selectionToggle(item("a"));
    expect(selectionState.items).toHaveLength(1);
    selectionToggle(item("a"));
    expect(selectionState.items).toHaveLength(0);
  });

  it("leaves selection mode when the last item is cleared", () => {
    publishPage([item("a")]);
    selectionEnter();
    expect(selectionState.on).toBe(true);
    selectionToggle(item("a"));
    selectionToggle(item("a"));
    expect(selectionState.on).toBe(false);
    expect(selectionState.items).toHaveLength(0);
    expect(render).toHaveBeenCalled();
  });

  it("selects the page as a unit and keeps other pages' picks", () => {
    publishPage([item("a"), item("b")]);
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
    const page = [item("a"), item("b")];
    publishPage(page);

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

  it("has no page when the grid is not showing", () => {
    publishPage([item("a")], false);
    expect(selectionBarModel().pageCount).toBe(0);
  });

  it("notifies subscribers on every pick", () => {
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

describe("batch ignore", () => {
  it("skips items that are already ignored and says so", () => {
    const entry = item("a");
    dpIgnore.ignoreScene(entry);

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

describe("ignore failures", () => {
  it("reports a storage failure instead of offering undo", () => {
    const broken = { endpoint: "", scene: { id: "" } };
    selectionState.on = true;
    selectionState.items = [broken];
    selectionIgnore();

    expect(toast).not.toHaveBeenCalled();
    expect(selectionState.on).toBe(false);
  });
});
