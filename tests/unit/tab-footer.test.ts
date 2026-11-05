import { beforeEach, describe, expect, it, vi } from "vitest";

type Store = typeof import("../../src/features/tab/state/tab-footer");

let store: Store;

beforeEach(async () => {
  vi.resetModules();
  store = await import("../../src/features/tab/state/tab-footer");
});

describe("tab footer store", () => {
  it("starts hidden", () => {
    expect(store.getTabFooter().visible).toBe(false);
  });

  it("publishes the page numbers and notifies once per change", () => {
    const listener = vi.fn();
    store.subscribeTabFooter(listener);

    store.updateTabFooter({ visible: true, page: 2, pageCount: 5 });
    expect(store.getTabFooter()).toMatchObject({
      visible: true,
      page: 2,
      pageCount: 5,
    });
    expect(listener).toHaveBeenCalledTimes(1);

    store.updateTabFooter({ page: 2 });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("routes page clicks through the registered handler", () => {
    const handler = vi.fn();
    store.setTabFooterHandler(handler);
    store.requestTabFooterPage(3);
    expect(handler).toHaveBeenCalledWith(3);
  });
});
