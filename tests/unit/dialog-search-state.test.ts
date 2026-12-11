import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getDialogSearchState,
  openDialogSearch,
  requestDialogSearch,
  searchGeneration,
  setSearchLoading,
  subscribeDialogSearch,
  updateDialogSearchScene,
} from "@/features/dialog/search/state";

const listeners = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  openDialogSearch({ id: 1 }, { code: "SSIS-001" });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the dialog search channel", () => {
  it("starts a scene with no request and no loading", () => {
    const state = getDialogSearchState();
    expect(state.request).toBeNull();
    expect(state.loading).toBe(false);
    expect(state.target?.scene.code).toBe("SSIS-001");
  });

  it("numbers requests so the panel sees each press", () => {
    requestDialogSearch();
    const first = getDialogSearchState().request;
    expect(first).toEqual({ seq: 1, query: null });
    expect(getDialogSearchState().loading).toBe(true);

    requestDialogSearch("  SSIS-001  ");
    const second = getDialogSearchState().request;
    expect(second?.seq).toBe(2);
    expect(second?.query).toBe("  SSIS-001  ");

    requestDialogSearch("   ");
    expect(getDialogSearchState().request?.query).toBeNull();
  });

  it("keeps the scene when the detail arrives", () => {
    updateDialogSearchScene({ code: "SSIS-002" });
    expect(getDialogSearchState().target?.scene.code).toBe("SSIS-002");
    expect(getDialogSearchState().target?.item).toEqual({ id: 1 });
  });

  it("publishes loading changes once", () => {
    const unsubscribe = subscribeDialogSearch(listeners);
    const generation = searchGeneration();
    setSearchLoading(true, generation);
    setSearchLoading(true, generation);
    setSearchLoading(false, generation);
    expect(listeners).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("ignores a loading change from an older session", () => {
    const generation = searchGeneration();
    openDialogSearch({ id: 2 }, { code: "SSIS-002" });
    setSearchLoading(true, generation);
    expect(getDialogSearchState().loading).toBe(false);
    setSearchLoading(true, searchGeneration());
    expect(getDialogSearchState().loading).toBe(true);
  });
});
