// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getSelection,
  selectionAll,
  selectionBarModel,
  selectionEnter,
  selectionIgnore,
  selectionToggle,
  setSelectionHandlers,
  useSelection,
} from "@/features/tab/selection";
import {
  type CardEntry,
  getTabView,
  publishTabView,
} from "@/features/tab/state/tab-view";
const decisionState = vi.hoisted(() => ({ ignored: new Set<string>() }));

vi.mock("../../src/stores/decisions", () => ({
  kindOf: (endpoint: string, id: string) =>
    decisionState.ignored.has(`${endpoint}:${id}`.toLowerCase())
      ? "ignored"
      : null,
  isIgnored: (endpoint: string, id: string) =>
    decisionState.ignored.has(`${endpoint}:${id}`.toLowerCase()),
  isWanted: () => false,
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
  clearKey: async (_kind: string, key: string) => {
    decisionState.ignored.delete(key);
    return { ok: true };
  },
  subscribe: () => () => undefined,
  reload: async () => undefined,
  whenReady: async () => undefined,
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
  decisionState.ignored.clear();
  localStorage.clear();
  useSelection.setState({
    on: false,
    keys: {},
    items: [],
    busy: false,
    prog: "",
  });
  publishTabView({
    cards: { visible: false, cards: [], zoom: 1, revision: 0 },
  });
  setSelectionHandlers({
    render,
    loadMissing: vi.fn(),
    toast,
  });
});

describe("selection state", () => {
  it("toggles an item", () => {
    selectionToggle(item("a"));
    expect(getSelection().items).toHaveLength(1);
    selectionToggle(item("a"));
    expect(getSelection().items).toHaveLength(0);
  });

  it("leaves selection mode when the last item is cleared", () => {
    publishPage([item("a")]);
    selectionEnter();
    expect(getSelection().on).toBe(true);
    selectionToggle(item("a"));
    selectionToggle(item("a"));
    expect(getSelection().on).toBe(false);
    expect(getSelection().items).toHaveLength(0);
    expect(render).toHaveBeenCalled();
  });

  it("selects the page as a unit and keeps other pages' picks", () => {
    publishPage([item("a"), item("b")]);
    const other = item("z");
    useSelection.setState({
      items: [other],
      keys: { "https://stashdb.org/graphql:z": 1 },
      on: true,
    });

    selectionAll();
    expect(getSelection().items.map((entry) => entry.scene.id)).toEqual([
      "z",
      "a",
      "b",
    ]);

    selectionAll();
    expect(getSelection().items.map((entry) => entry.scene.id)).toEqual(["z"]);
  });

  it("toggles the page as a unit across rebuilt card objects", () => {
    publishPage([item("a"), item("b")]);
    selectionAll();
    expect(getSelection().items.map((entry) => entry.scene.id)).toEqual([
      "a",
      "b",
    ]);

    // The grid rebuilds its items on the next read; the same keys are the
    // same cards, and the toggle must not leave duplicates behind.
    publishPage([item("a"), item("b")]);
    selectionAll();
    expect(getSelection().items).toEqual([]);

    selectionAll();
    expect(getSelection().items.map((entry) => entry.scene.id)).toEqual([
      "a",
      "b",
    ]);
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

  it("does not light select-all from another page's picks", () => {
    publishPage([item("a"), item("b")]);
    selectionAll();
    // Page 2, nothing selected here.
    publishPage([item("c"), item("d")]);

    expect(selectionBarModel()).toMatchObject({
      count: 2,
      pageCount: 2,
      allOn: false,
    });

    // The first click on the button selects this page, as its title says.
    selectionAll();
    expect(selectionBarModel()).toMatchObject({ count: 4, allOn: true });
  });

  it("has no page when the grid is not showing", () => {
    publishPage([item("a")], false);
    expect(selectionBarModel().pageCount).toBe(0);
  });

  it("notifies subscribers on every pick", () => {
    const listener = vi.fn();
    const unsubscribe = useSelection.subscribe(listener);

    selectionToggle(item("a"));
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    selectionToggle(item("a"));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("batch ignore", () => {
  it("skips items that are already ignored and says so", async () => {
    const entry = item("a");
    decisionState.ignored.add("https://stashdb.org/graphql:a");

    getSelection().on = true;
    selectionToggle(entry);
    await selectionIgnore();

    expect(getSelection().items).toHaveLength(0);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0]?.[0]).toContain("already ignored");
    // The existing record is untouched.
    expect(decisionState.ignored.has("https://stashdb.org/graphql:a")).toBe(
      true
    );
  });

  it("ignores new items and reports the count", async () => {
    getSelection().on = true;
    selectionToggle(item("a"));
    await selectionIgnore();

    expect(decisionState.ignored.has("https://stashdb.org/graphql:a")).toBe(
      true
    );
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0]?.[0]).toContain("ignored");
    // The undo action is gone with the native toast: no options are passed.
    expect(toast.mock.calls[0]?.[1]).toBeUndefined();
  });
});

describe("ignore failures", () => {
  it("reports a storage failure instead of offering undo", async () => {
    const broken = { endpoint: "", scene: { id: "" } };
    getSelection().on = true;
    getSelection().items = [broken];
    await selectionIgnore();

    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0]?.[1]).toEqual({ variant: "danger" });
    expect(getSelection().on).toBe(false);
  });
});
