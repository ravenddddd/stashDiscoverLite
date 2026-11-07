// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  callBoxSceneList: vi.fn(),
  captureRanks: vi.fn(),
  catalogUpsert: vi.fn(),
  replaceOwnedKeys: vi.fn(),
  syncNext: vi.fn(),
  syncReport: vi.fn(),
  syncTargets: vi.fn(),
  subscriptionsList: vi.fn(),
  callGQL: vi.fn(),
  getStashBoxes: vi.fn(),
  getPluginSettings: vi.fn(),
}));

vi.mock("../../src/api/boxes", () => ({
  callBoxSceneList: mocks.callBoxSceneList,
}));
vi.mock("../../src/api/catalog", () => ({
  captureRanks: mocks.captureRanks,
  catalogUpsert: mocks.catalogUpsert,
  replaceOwnedKeys: mocks.replaceOwnedKeys,
  syncNext: mocks.syncNext,
  syncReport: mocks.syncReport,
  syncTargets: mocks.syncTargets,
  subscriptionsList: mocks.subscriptionsList,
}));
vi.mock("../../src/api/stash", () => ({ callGQL: mocks.callGQL }));
vi.mock("../../src/config/boxes", () => ({
  getStashBoxes: mocks.getStashBoxes,
}));
vi.mock("../../src/config/settings", () => ({
  getPluginSettings: mocks.getPluginSettings,
}));

import { runCatalogSync } from "@/sync/catalog-sync";

const BOX = "https://box/graphql";

function wireQueries(): void {
  mocks.callGQL.mockImplementation(async (query: string) => {
    if (query.includes("findScenes")) {
      return {
        findScenes: {
          count: 1,
          scenes: [
            {
              code: "ABC-001",
              stash_ids: [{ endpoint: BOX, stash_id: "OWNED" }],
            },
          ],
        },
      };
    }
    throw new Error(`unexpected query: ${query}`);
  });
}

beforeEach(() => {
  localStorage.clear();
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.getStashBoxes.mockResolvedValue([{ name: "Box", endpoint: BOX }]);
  mocks.getPluginSettings.mockResolvedValue({ recentDays: "30" });
  mocks.syncTargets.mockResolvedValue({ added: 3, total: 3 });
  // The targets come from the subscriptions, not from the library.
  mocks.subscriptionsList.mockResolvedValue([
    { entityType: "performer", localId: "1", endpoint: BOX, stashId: "P1" },
    { entityType: "studio", localId: "s1", endpoint: BOX, stashId: "S1" },
  ]);
  mocks.replaceOwnedKeys.mockResolvedValue({ count: 2 });
  mocks.catalogUpsert.mockResolvedValue({
    upserted: 1,
    known: 0,
    errors: [],
  });
  mocks.syncReport.mockResolvedValue(undefined);
  wireQueries();
});

describe("runCatalogSync", () => {
  it("queues targets, replaces the owned snapshot and crawls one page", async () => {
    mocks.syncNext
      .mockResolvedValueOnce({
        endpoint: BOX,
        kind: "performer",
        target_id: "p1",
        cursor_page: 1,
      })
      .mockResolvedValueOnce(null);
    mocks.callBoxSceneList.mockResolvedValue({
      count: 1,
      scenes: [{ id: "sc1", release_date: "2024-01-01" }],
      hasMore: false,
    });

    const summary = await runCatalogSync({ maxPages: 5 });

    expect(mocks.syncTargets).toHaveBeenCalledWith(
      expect.arrayContaining([
        { endpoint: BOX, kind: "performer", targetId: "p1" },
        { endpoint: BOX, kind: "studio", targetId: "s1" },
        { endpoint: BOX, kind: "recent", targetId: "" },
      ])
    );
    expect(mocks.replaceOwnedKeys).toHaveBeenCalledWith(
      expect.arrayContaining([`${BOX}:owned`, "code:abc-001"])
    );
    expect(mocks.callBoxSceneList).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: BOX }),
      {
        performers: { value: ["p1"], modifier: "INCLUDES" },
        sort: "DATE",
        direction: "DESC",
        page: 1,
        per_page: 100,
      }
    );
    expect(mocks.syncReport).toHaveBeenCalledWith(
      expect.objectContaining({
        cursorPage: 1,
        status: "done",
        lastFullAt: expect.any(Number),
      })
    );
    expect(summary).toEqual({
      targets: 3,
      pages: 1,
      upserted: 1,
      errors: [],
    });
  });

  it("captures a trending page as a ranking and stops after it", async () => {
    mocks.syncNext
      .mockResolvedValueOnce({
        endpoint: BOX,
        kind: "trending",
        target_id: "",
        cursor_page: 1,
      })
      .mockResolvedValueOnce(null);
    mocks.callBoxSceneList.mockResolvedValue({
      count: 3,
      scenes: [{ id: "a" }, { id: "b" }, { id: "c" }],
      hasMore: true,
    });

    await runCatalogSync({ maxPages: 3 });

    // The order is the information: the page arrives in rank order.
    expect(mocks.captureRanks).toHaveBeenCalledWith(BOX, "trending", [
      { id: "a", rank: 1 },
      { id: "b", rank: 2 },
      { id: "c", rank: 3 },
    ]);
    expect(mocks.callBoxSceneList).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: BOX }),
      expect.objectContaining({ sort: "TRENDING", page: 1 })
    );
    // One page and the target is done, whatever `hasMore` says.
    expect(mocks.syncReport).toHaveBeenCalledTimes(1);
    expect(mocks.syncReport).toHaveBeenCalledWith(
      expect.objectContaining({ status: "done", cursorPage: 1 })
    );
  });

  it("reports a source failure and keeps the cursor", async () => {
    mocks.syncNext
      .mockResolvedValueOnce({
        endpoint: BOX,
        kind: "performer",
        target_id: "p1",
        cursor_page: 4,
      })
      .mockResolvedValueOnce(null);
    mocks.callBoxSceneList.mockRejectedValue(new Error("429"));

    const summary = await runCatalogSync({ maxPages: 2 });

    expect(mocks.syncReport).toHaveBeenCalledWith(
      expect.objectContaining({
        cursorPage: 4,
        status: "error",
        error: expect.stringContaining("429"),
      })
    );
    expect(summary.errors).toHaveLength(1);
    expect(summary.pages).toBe(0);
  });

  it("does nothing when the queue is empty", async () => {
    mocks.syncNext.mockResolvedValue(null);

    const summary = await runCatalogSync();

    expect(summary).toEqual({
      targets: 3,
      pages: 0,
      upserted: 0,
      errors: [],
    });
    expect(mocks.callBoxSceneList).not.toHaveBeenCalled();
  });
});
