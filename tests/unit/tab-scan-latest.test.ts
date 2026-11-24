// @vitest-environment jsdom
/**
 * "Scan for new releases": the tab's synchronous head refresh.
 *
 * It is the TTL path, asked for now — the backend clears the stream's clock
 * and walks from the head until it meets known rows — so the page has to
 * reload from page 1 afterwards, say what moved, and leave the list alone
 * when a full scan holds the stream.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionState } from "@/features/tab/state/session";

const ENDPOINT = "https://box.test/graphql";

const mocks = vi.hoisted(() => ({
  catalogLatest: vi.fn(),
  runPluginTask: vi.fn(),
  loadTabPage: vi.fn(),
  loadTabAll: vi.fn(),
  repaint: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/features/tab/data/runtime", () => ({
  requestTabRepaint: () => mocks.repaint(),
}));

vi.mock("@/features/tab/data/sources", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/tab/data/sources")>();
  return {
    ...actual,
    confirmTabHead: vi.fn(),
    loadTabAll: () => mocks.loadTabAll(),
    loadTabPage: (...args: unknown[]) => mocks.loadTabPage(...args),
    sortCachedMissing: vi.fn(),
  };
});

vi.mock("@/api/catalog", () => ({
  catalogLatest: (...args: unknown[]) => mocks.catalogLatest(...args),
  runPluginTask: (...args: unknown[]) => mocks.runPluginTask(...args),
  scanScope: vi.fn(),
}));

vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => mocks.toast(...args),
}));

vi.mock("@/features/tab/selection", () => ({
  useSelection: { setState: vi.fn() },
}));

import { scanLatest } from "@/features/tab/controller";

beforeEach(() => {
  vi.clearAllMocks();
  sessionState.queryBoxes = [{ endpoint: ENDPOINT }];
  sessionState.boxStashIds = { [ENDPOINT]: ["st1"] };
  sessionState.entityType = "performer";
  sessionState.currentPage = 3;
  sessionState.tabComplete = false;
  sessionState.tabCeiling = 12;
  mocks.loadTabPage.mockResolvedValue(undefined);
  mocks.loadTabAll.mockResolvedValue(undefined);
  mocks.catalogLatest.mockResolvedValue({
    ok: true,
    locked: false,
    pages: 1,
    added: 2,
    total: 300,
    rows: 302,
    fetched_at: 1,
  });
});

describe("scanLatest", () => {
  it("refreshes the entity's head and restarts the list at page 1", async () => {
    await scanLatest();
    expect(mocks.catalogLatest).toHaveBeenCalledWith({
      endpoint: ENDPOINT,
      stream: "entity:performer:st1",
    });
    expect(sessionState.currentPage).toBe(1);
    // The head may have grown; a ceiling proved before this read is stale.
    expect(sessionState.tabCeiling).toBeNull();
    expect(mocks.loadTabPage).toHaveBeenCalledWith(1);
    expect(mocks.toast).toHaveBeenCalledWith(
      "Checked for new releases: 1 pages read, 2 new"
    );
  });

  it("says a scan is running instead of queueing behind it", async () => {
    mocks.catalogLatest.mockResolvedValue({
      ok: false,
      locked: true,
      pages: 0,
      added: 0,
      total: 0,
    });
    await scanLatest();
    expect(sessionState.currentPage).toBe(3);
    expect(mocks.loadTabPage).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(
      "A scan is running — try again shortly"
    );
  });

  it("re-reads the local list when the tab already holds it whole", async () => {
    sessionState.tabComplete = true;
    await scanLatest();
    expect(mocks.loadTabAll).toHaveBeenCalled();
    expect(mocks.loadTabPage).not.toHaveBeenCalled();
    expect(sessionState.currentPage).toBe(1);
  });

  it("surfaces a failed read without touching the list", async () => {
    mocks.catalogLatest.mockRejectedValue(new Error("source unavailable"));
    await scanLatest();
    expect(mocks.toast).toHaveBeenCalledWith("source unavailable", {
      variant: "danger",
    });
    expect(mocks.loadTabPage).not.toHaveBeenCalled();
    expect(sessionState.currentPage).toBe(3);
  });
});
