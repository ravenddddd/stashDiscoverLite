import { beforeEach, describe, expect, it, vi } from "vitest";

type Store = typeof import("../../src/features/tab/state/tab-controls");

let store: Store;

beforeEach(async () => {
  vi.resetModules();
  store = await import("../../src/features/tab/state/tab-controls");
});

describe("tab controls store", () => {
  it("starts hidden with the defaults", () => {
    expect(store.getTabControls()).toMatchObject({
      visible: false,
      searchQuery: "",
      sortDir: "DESC",
      perPage: 40,
      displayMode: "grid",
      zoom: 1,
      selecting: false,
    });
  });

  it("publishes a change once and keeps the rest", () => {
    const listener = vi.fn();
    store.subscribeTabControls(listener);

    store.updateTabControls({ visible: true, perPage: 80 });
    expect(store.getTabControls()).toMatchObject({
      visible: true,
      perPage: 80,
      displayMode: "grid",
    });
    expect(listener).toHaveBeenCalledTimes(1);

    store.updateTabControls({ perPage: 80 });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("exposes the handler bag the component calls", () => {
    const onSearch = vi.fn();
    store.setTabControlHandlers({ onSearch });
    store.getTabControlHandlers().onSearch?.("abc");
    expect(onSearch).toHaveBeenCalledWith("abc");
  });
});
