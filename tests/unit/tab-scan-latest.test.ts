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
import { sessionState } from "@/features/discover-tab/state/session";

const ENDPOINT = "https://box.test/graphql";

const mocks = vi.hoisted(() => ({
  catalogLatest: vi.fn(),
  runPluginTask: vi.fn(),
  read: vi.fn(),
  repaint: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/features/discover-tab/data/runtime", () => ({
  requestTabRepaint: () => mocks.repaint(),
}));

vi.mock("@/data/scene-window", () => ({
  streamSceneWindow: () => ({
    read: (...args: unknown[]) => mocks.read(...args),
  }),
}));
vi.mock("@/lib/image-cache", () => ({
  prefetchImages: vi.fn(),
  noteImage: vi.fn(),
}));

vi.mock("@/api/catalog", () => ({
  catalogLatest: (...args: unknown[]) => mocks.catalogLatest(...args),
}));
vi.mock("@/api/tasks", () => ({
  runPluginTask: (...args: unknown[]) => mocks.runPluginTask(...args),
  scanScope: vi.fn(),
}));

vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => mocks.toast(...args),
}));

import { scanLatest } from "@/features/discover-tab/controller";

beforeEach(() => {
  vi.clearAllMocks();
  sessionState.queryBoxes = [{ endpoint: ENDPOINT }];
  sessionState.boxStashIds = { [ENDPOINT]: ["st1"] };
  sessionState.entityType = "performer";
  sessionState.currentPage = 3;
  mocks.read.mockResolvedValue(page());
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

/** An empty page; the head scan only cares that page 1 was read again. */
function page(): Record<string, unknown> {
  return {
    items: [],
    count: 0,
    window: { matched: 0, reach: 0, whole: true, ended: true },
    ended: true,
    refreshed: false,
    fetchedAt: 1,
    owned: null,
  };
}

describe("scanLatest", () => {
  it("refreshes the entity's head and restarts the list at page 1", async () => {
    await scanLatest();
    expect(mocks.catalogLatest).toHaveBeenCalledWith({
      endpoint: ENDPOINT,
      stream: "entity:performer:st1",
    });
    expect(sessionState.currentPage).toBe(1);
    // The head may have grown; the read that follows answers a fresh window.
    expect(mocks.read.mock.calls.map(([readPage]) => readPage)).toEqual([1]);
    expect(mocks.toast).toHaveBeenCalledWith("Scan for new releases finished");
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
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(
      "A scan is running — try again shortly"
    );
  });

  it("re-reads page 1 whether or not the stream is stored whole", async () => {
    await scanLatest();
    // New rows land at the head: the paged list re-reads where the reader
    // just looked, and there is no local mode to reload instead.
    expect(mocks.read.mock.calls.map(([readPage]) => readPage)).toEqual([1]);
    expect(sessionState.currentPage).toBe(1);
  });

  it("surfaces a failed read without touching the list", async () => {
    mocks.catalogLatest.mockRejectedValue(new Error("source unavailable"));
    await scanLatest();
    expect(mocks.toast).toHaveBeenCalledWith("source unavailable", {
      variant: "danger",
    });
    expect(mocks.read).not.toHaveBeenCalled();
    expect(sessionState.currentPage).toBe(3);
  });
});
