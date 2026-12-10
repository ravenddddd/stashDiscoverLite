// @vitest-environment jsdom
/**
 * The full filmography scan is a Stash task: the page queues it, waits for
 * the job to leave the queue, and reports what the store gained.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sessionState } from "@/features/discover-tab/state/session";

const ENDPOINT = "https://box.test/graphql";

const mocks = vi.hoisted(() => ({
  runPluginTask: vi.fn(),
  scanScope: vi.fn(),
  catalogLatest: vi.fn(),
  waitPluginTask: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/api/tasks", () => ({
  runPluginTask: (...args: unknown[]) => mocks.runPluginTask(...args),
  scanScope: (...args: unknown[]) => mocks.scanScope(...args),
  waitPluginTask: (...args: unknown[]) => mocks.waitPluginTask(...args),
}));
vi.mock("@/api/catalog", () => ({
  catalogLatest: (...args: unknown[]) => mocks.catalogLatest(...args),
}));
vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => mocks.toast(...args),
}));

import { scanEntity } from "@/features/discover-tab/controller";

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(sessionState, {
    entityType: "performer",
    queryBoxes: [{ endpoint: ENDPOINT, name: "Box" }],
    boxStashIds: { [ENDPOINT]: ["p1"] },
  });
  mocks.scanScope.mockReturnValue("scope");
  mocks.runPluginTask.mockResolvedValue("job-1");
});

describe("scanEntity", () => {
  it("says when the task started and finished", async () => {
    mocks.waitPluginTask.mockResolvedValue({ outcome: "finished", error: "" });

    await scanEntity();

    expect(mocks.toast).toHaveBeenCalledWith(
      "Scan the full filmography started"
    );
    expect(mocks.toast).toHaveBeenCalledWith(
      "Scan the full filmography finished"
    );
  });

  it("says when the task did not finish", async () => {
    mocks.waitPluginTask.mockResolvedValue({ outcome: "cancelled", error: "" });

    await scanEntity();

    expect(mocks.toast).toHaveBeenCalledWith(
      "Scan the full filmography failed: it did not finish",
      { variant: "danger" }
    );
  });

  it("reports a failed task with its reason", async () => {
    mocks.waitPluginTask.mockResolvedValue({
      outcome: "failed",
      error: "source unavailable",
    });

    await scanEntity();

    expect(mocks.toast).toHaveBeenCalledWith(
      "Scan the full filmography failed: source unavailable",
      { variant: "danger" }
    );
  });
});
