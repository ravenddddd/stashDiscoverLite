import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  decisionSet: vi.fn(),
  decisionClear: vi.fn(),
  decisionsList: vi.fn(),
}));
vi.mock("@/api/decisions", () => api);

import {
  decisionKindOf,
  markedAt,
  reloadDecisions,
  setDecision,
} from "@/stores/decisions";

const ENDPOINT = "https://box.test/graphql";
const SCENE = "s1";
const KEY = "https://box.test/graphql:s1";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("a failed decision write", () => {
  it("restores both the kind and the mark it replaced", async () => {
    api.decisionsList.mockResolvedValue([
      { key: KEY, kind: "wanted", created_at: 1000 },
    ]);
    await reloadDecisions();
    api.decisionSet.mockRejectedValue(new Error("down"));

    const result = await setDecision("ignored", ENDPOINT, SCENE);

    expect(result.ok).toBe(false);
    // The row was already marked; the failed write must not erase its time.
    expect(decisionKindOf(ENDPOINT, SCENE)).toBe("wanted");
    expect(markedAt(ENDPOINT, SCENE)).toBe(1000);
  });

  it("leaves an undecided row undecided", async () => {
    api.decisionsList.mockResolvedValue([]);
    await reloadDecisions();
    api.decisionSet.mockRejectedValue(new Error("down"));

    await setDecision("ignored", ENDPOINT, SCENE);

    expect(decisionKindOf(ENDPOINT, SCENE)).toBeNull();
    expect(markedAt(ENDPOINT, SCENE)).toBe(0);
  });
});
