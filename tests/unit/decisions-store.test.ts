import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  decisionSet: vi.fn(),
  decisionClear: vi.fn(),
  decisionsList: vi.fn(),
}));
vi.mock("@/api/decisions", () => api);

import {
  clearDecision,
  decisionKindOf,
  markedAt,
  reloadDecisions,
  setDecision,
  useDecisions,
} from "@/stores/decisions";

function deferred<T = void>(): {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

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

describe("async write races", () => {
  it("keeps a decision made while a list reload is in flight", async () => {
    const list =
      deferred<Array<{ key: string; kind: "wanted"; created_at: number }>>();
    api.decisionsList.mockReturnValue(list.promise);
    api.decisionSet.mockResolvedValue({});

    const reloading = reloadDecisions();
    await Promise.resolve();
    await setDecision("hidden", ENDPOINT, SCENE);
    list.resolve([{ key: KEY, kind: "wanted", created_at: 1000 }]);
    await reloading;

    expect(decisionKindOf(ENDPOINT, SCENE)).toBe("hidden");
  });

  it("does not let an older failed write erase a newer click", async () => {
    api.decisionsList.mockResolvedValue([]);
    await reloadDecisions();
    const first = deferred();
    api.decisionSet
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({});

    const older = setDecision("hidden", ENDPOINT, SCENE);
    await Promise.resolve();
    const newer = setDecision("wanted", ENDPOINT, SCENE);
    await newer;
    first.reject(new Error("down"));
    await older;

    expect(decisionKindOf(ENDPOINT, SCENE)).toBe("wanted");
  });

  it("does not let an older failed clear erase a newer decision", async () => {
    api.decisionsList.mockResolvedValue([
      { key: KEY, kind: "wanted", created_at: 1000 },
    ]);
    await reloadDecisions();
    const clear = deferred();
    api.decisionClear.mockReturnValue(clear.promise);
    api.decisionSet.mockResolvedValue({});

    const clearing = clearDecision("wanted", ENDPOINT, SCENE);
    await Promise.resolve();
    await setDecision("hidden", ENDPOINT, SCENE);
    clear.reject(new Error("down"));
    await clearing;

    expect(decisionKindOf(ENDPOINT, SCENE)).toBe("hidden");
  });
});
