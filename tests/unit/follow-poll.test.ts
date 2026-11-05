import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { callBoxSceneList } from "../../src/api/boxes";
import { getStashBoxes } from "../../src/config/boxes";
import { getPluginSettings } from "../../src/config/settings";
import { dpIgnore } from "../../src/stores/ignore";
import { dpPollFollowed } from "../../src/stores/follow-poll";

vi.mock("../../src/api/boxes", () => ({ callBoxSceneList: vi.fn() }));
vi.mock("../../src/config/boxes", () => ({ getStashBoxes: vi.fn() }));
vi.mock("../../src/config/settings", () => ({ getPluginSettings: vi.fn() }));

const mockSceneList = vi.mocked(callBoxSceneList);
const mockBoxes = vi.mocked(getStashBoxes);
const mockSettings = vi.mocked(getPluginSettings);

const NOW = 1_800_000_000_000;
const ENDPOINT = "https://stashdb.org/graphql";
const TODAY = "2026-11-05";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => map.clear(),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

function scene(id = "box-1", code = "ABC-001") {
  return {
    id,
    title: "Scene",
    code,
    release_date: TODAY,
    performers: [{ as: "", performer: { id: "S1", name: "P", images: [] } }],
    studio: null,
    tags: [],
    urls: [],
    details: "",
    duration: 0,
    images: [],
  };
}

function followPerformer() {
  localStorage.setItem(
    "SDR:dp:follow.v1",
    JSON.stringify({
      performers: { S1: { endpoint: ENDPOINT, stashId: "S1" } },
    })
  );
}

/** Runs the poll and lets the module's rate limiter dispatch. */
async function runPoll(force = true) {
  const promise = dpPollFollowed(force);
  // The limiter keeps its last-dispatch time across tests, and the fake clock
  // restarts at NOW each time; advancing well past the interval covers that.
  await vi.advanceTimersByTimeAsync(2000);
  return promise;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubGlobal("localStorage", memoryStorage());
  vi.stubGlobal("window", {
    dispatchEvent: vi.fn(),
  });
  vi.stubGlobal(
    "CustomEvent",
    class {
      constructor(
        public type: string,
        public init?: unknown
      ) {}
    }
  );
  dpIgnore.reload();
  mockSceneList.mockReset();
  mockBoxes.mockReset();
  mockSettings.mockReset();
  mockBoxes.mockResolvedValue([{ name: "StashDB", endpoint: ENDPOINT }]);
  mockSettings.mockResolvedValue({});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the throttle", () => {
  it("returns the cached count without querying inside the window", async () => {
    localStorage.setItem(
      "SDR:dp:poll.v1",
      JSON.stringify({ lastAt: NOW - 1000 })
    );
    localStorage.setItem("SDR:dp:unread.v1", JSON.stringify({ n: 4 }));

    await expect(dpPollFollowed()).resolves.toBe(4);
    expect(mockSceneList).not.toHaveBeenCalled();
  });

  it("does nothing when the discover page is switched off", async () => {
    localStorage.setItem("SDR:discoverOn", "0");
    await expect(dpPollFollowed(true)).resolves.toBe(0);
    expect(mockSceneList).not.toHaveBeenCalled();
  });

  it("does nothing when notifications are muted", async () => {
    localStorage.setItem("SDR:dp:notify", "0");
    await expect(dpPollFollowed(true)).resolves.toBe(0);
    expect(mockSceneList).not.toHaveBeenCalled();
  });
});

describe("counting", () => {
  it("counts a followed performer's new scene", async () => {
    followPerformer();
    mockSceneList.mockResolvedValue({
      count: 1,
      scenes: [scene()],
      hasMore: false,
    });

    await expect(runPoll()).resolves.toBe(1);
    expect(
      JSON.parse(localStorage.getItem("SDR:dp:unread.v1") || "{}")
    ).toMatchObject({ n: 1 });
    expect(localStorage.getItem("SDR:dp:poll.v1")).not.toBeNull();
  });

  it("skips a scene the library already owns", async () => {
    followPerformer();
    localStorage.setItem(
      "SDR:dp:stashdb.org:local.v1",
      JSON.stringify({
        ownedKeys: { "code:abc-001": 1 },
        linked: [{ stashId: "S1" }],
      })
    );
    mockSceneList.mockResolvedValue({
      count: 1,
      scenes: [scene()],
      hasMore: false,
    });

    await expect(runPoll()).resolves.toBe(0);
  });

  it("skips a scene that was read", async () => {
    followPerformer();
    localStorage.setItem(
      "SDR:dp:read.v1",
      JSON.stringify({ marks: { [`${ENDPOINT}:box-1`]: true } })
    );
    mockSceneList.mockResolvedValue({
      count: 1,
      scenes: [scene()],
      hasMore: false,
    });

    await expect(runPoll()).resolves.toBe(0);
  });

  it("skips an ignored scene", async () => {
    followPerformer();
    dpIgnore.ignoreScene({
      endpoint: ENDPOINT,
      scene: { id: "box-1", code: "ABC-001" },
    });
    mockSceneList.mockResolvedValue({
      count: 1,
      scenes: [scene()],
      hasMore: false,
    });

    await expect(runPoll()).resolves.toBe(0);
  });

  it("stamps zero when nothing is followed", async () => {
    await expect(runPoll()).resolves.toBe(0);
    expect(mockSceneList).not.toHaveBeenCalled();
    expect(
      JSON.parse(localStorage.getItem("SDR:dp:unread.v1") || "{}")
    ).toMatchObject({ n: 0 });
  });
});
