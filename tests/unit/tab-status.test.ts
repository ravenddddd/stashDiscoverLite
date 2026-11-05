import { beforeEach, describe, expect, it, vi } from "vitest";

type Store = typeof import("../../src/state/tab-status");

let store: Store;

beforeEach(async () => {
  vi.resetModules();
  store = await import("../../src/state/tab-status");
});

describe("tab status store", () => {
  it("starts empty", () => {
    expect(store.getTabStatus()).toMatchObject({
      sceneCount: 0,
      sourceCount: 0,
      syncing: false,
      syncError: "",
    });
  });

  it("notifies subscribers and swaps the snapshot", () => {
    const seen: number[] = [];
    const unsubscribe = store.subscribeTabStatus(() => {
      seen.push(store.getTabStatus().sceneCount);
    });

    const before = store.getTabStatus();
    store.updateTabStatus({ sceneCount: 12, sourceCount: 2 });

    expect(store.getTabStatus().sceneCount).toBe(12);
    expect(store.getTabStatus()).not.toBe(before);
    expect(seen).toEqual([12]);

    unsubscribe();
    store.updateTabStatus({ sceneCount: 13 });
    expect(seen).toEqual([12]);
  });

  it("does not notify when nothing changed", () => {
    const listener = vi.fn();
    store.subscribeTabStatus(listener);

    store.updateTabStatus({ sceneCount: 5 });
    store.updateTabStatus({ sceneCount: 5 });
    store.updateTabStatus({});

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps unrelated fields when patching one", () => {
    store.updateTabStatus({ sceneCount: 3, sourceCount: 2 });
    store.updateTabStatus({ syncing: true });

    expect(store.getTabStatus()).toMatchObject({
      sceneCount: 3,
      sourceCount: 2,
      syncing: true,
    });
  });
});
