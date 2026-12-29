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
  useDecisions,
} from "@/stores/decisions";

const ENDPOINT = "https://box.test/graphql";
const SCENE = "s1";
const KEY = "https://box.test/graphql:s1";

beforeEach(() => {
  vi.clearAllMocks();
  useDecisions.setState({ decisions: new Map(), loaded: false });
});

describe("a failed decision write", () => {
  it("restores both the kind and the mark it replaced", async () => {
    api.decisionsList.mockResolvedValue([
      { key: KEY, kind: "wanted", created_at: 1000 },
    ]);
    await reloadDecisions();
    api.decisionSet.mockRejectedValue(new Error("down"));

    const result = await setDecision("hidden", ENDPOINT, SCENE);

    expect(result.ok).toBe(false);
    // The row was already marked; the failed write must not erase its time.
    expect(decisionKindOf(ENDPOINT, SCENE)).toBe("wanted");
    expect(markedAt(ENDPOINT, SCENE)).toBe(1000);
  });

  it("leaves an undecided row undecided", async () => {
    api.decisionsList.mockResolvedValue([]);
    await reloadDecisions();
    api.decisionSet.mockRejectedValue(new Error("down"));

    await setDecision("hidden", ENDPOINT, SCENE);

    expect(decisionKindOf(ENDPOINT, SCENE)).toBeNull();
    expect(markedAt(ENDPOINT, SCENE)).toBe(0);
  });
});

describe("decision notifications", () => {
  it("notifies subscribers when a decision changes", async () => {
    api.decisionsList.mockResolvedValue([]);
    await reloadDecisions();
    const seen: Array<string | null> = [];
    const stop = useDecisions.subscribe(() => {
      seen.push(decisionKindOf(ENDPOINT, SCENE));
    });
    api.decisionSet.mockResolvedValue({});

    await setDecision("hidden", ENDPOINT, SCENE);
    stop();

    expect(seen).toEqual(["hidden"]);
  });
});
