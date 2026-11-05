import { beforeEach, describe, expect, it, vi } from "vitest";

type Store = typeof import("../../src/features/tab/state/tab-panel");

let store: Store;

beforeEach(async () => {
  vi.resetModules();
  store = await import("../../src/features/tab/state/tab-panel");
});

describe("tab panel store", () => {
  it("starts hidden", () => {
    expect(store.getTabPanel().visible).toBe(false);
  });

  it("publishes every revision so the find block can be rebuilt", () => {
    const listener = vi.fn();
    store.subscribeTabPanel(listener);

    store.updateTabPanel({
      visible: true,
      kind: "no-match",
      foundCount: 12,
      revision: 1,
    });
    expect(store.getTabPanel()).toMatchObject({
      visible: true,
      kind: "no-match",
      foundCount: 12,
    });
    expect(listener).toHaveBeenCalledTimes(1);

    store.updateTabPanel({ revision: 2 });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("re-publishes when a source row changes", () => {
    const listener = vi.fn();
    store.subscribeTabPanel(listener);
    store.updateTabPanel({
      visible: true,
      kind: "loading",
      sources: [{ name: "A", dotKind: "pending", status: "…", warn: false }],
    });
    store.updateTabPanel({
      sources: [{ name: "A", dotKind: "ok", status: "1", warn: false }],
    });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("exposes the handler bag", () => {
    const onRetry = vi.fn();
    store.setTabPanelHandlers({ onRetry });
    store.getTabPanelHandlers().onRetry?.();
    expect(onRetry).toHaveBeenCalled();
  });
});
