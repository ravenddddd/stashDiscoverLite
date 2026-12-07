import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getModalSearchState,
  openModalSearch,
  requestModalSearch,
  setSearchLoading,
  subscribeModalSearch,
  updateModalSearchScene,
} from "@/features/modal/search/state";

const listeners = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  openModalSearch({ id: 1 }, { code: "SSIS-001" });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the modal search channel", () => {
  it("starts a scene with no request and no loading", () => {
    const state = getModalSearchState();
    expect(state.request).toBeNull();
    expect(state.loading).toBe(false);
    expect(state.target?.scene.code).toBe("SSIS-001");
  });

  it("numbers requests so the panel sees each press", () => {
    requestModalSearch();
    const first = getModalSearchState().request;
    expect(first).toEqual({ seq: 1, query: null });
    expect(getModalSearchState().loading).toBe(true);

    requestModalSearch("  SSIS-001  ");
    const second = getModalSearchState().request;
    expect(second?.seq).toBe(2);
    expect(second?.query).toBe("  SSIS-001  ");

    requestModalSearch("   ");
    expect(getModalSearchState().request?.query).toBeNull();
  });

  it("keeps the scene when the detail arrives", () => {
    updateModalSearchScene({ code: "SSIS-002" });
    expect(getModalSearchState().target?.scene.code).toBe("SSIS-002");
    expect(getModalSearchState().target?.item).toEqual({ id: 1 });
  });

  it("publishes loading changes once", () => {
    const unsubscribe = subscribeModalSearch(listeners);
    setSearchLoading(true);
    setSearchLoading(true);
    setSearchLoading(false);
    expect(listeners).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});
