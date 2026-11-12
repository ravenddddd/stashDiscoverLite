// @vitest-environment jsdom
/**
 * `loadMissingScenes` is several round trips. When the reader switches
 * entity while one is in flight, the old answer must not be written into the
 * new entity's state — not its links, its sources or its counts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ENDPOINT = "https://box.test/graphql";

const mocks = vi.hoisted(() => ({
  performer: vi.fn(),
  studio: vi.fn(),
  tag: vi.fn(),
  getStashBoxes: vi.fn(),
  readPluginSettings: vi.fn(),
  countOwned: vi.fn(),
  loadTabPage: vi.fn(),
  entitySources: vi.fn(),
  pickEntitySource: vi.fn(),
  repaint: vi.fn(),
  selection: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/features/tab/data/runtime", () => ({
  requestTabRepaint: () => mocks.repaint(),
}));

vi.mock("@/features/tab/data/local", () => ({
  LOCAL_LOADERS: {
    performer: mocks.performer,
    studio: mocks.studio,
    tag: mocks.tag,
  },
  loadLocalPerformer: mocks.performer,
}));

vi.mock("@/config/boxes", () => ({
  getStashBoxes: () => mocks.getStashBoxes(),
}));

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () => mocks.readPluginSettings(),
  settingFlag: (value: unknown, fallback = false) =>
    typeof value === "boolean" ? value : fallback,
}));

vi.mock("@/data/local-owned", () => ({
  countOwnedOnSource: (...args: unknown[]) => mocks.countOwned(...args),
}));

vi.mock("@/features/tab/data/sources", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/tab/data/sources")>();
  return {
    ...actual,
    confirmTabHead: vi.fn(),
    loadTabAll: vi.fn(),
    loadTabPage: (...args: unknown[]) => mocks.loadTabPage(...args),
    sortCachedMissing: vi.fn(),
  };
});

vi.mock("@/features/tab/selection", () => ({
  useSelection: { setState: (...args: unknown[]) => mocks.selection(...args) },
}));

vi.mock("@/config/source-order", () => ({
  entitySources: (...args: unknown[]) => mocks.entitySources(...args),
  pickEntitySource: (...args: unknown[]) => mocks.pickEntitySource(...args),
}));

vi.mock("@/api/catalog", () => ({
  runPluginTask: vi.fn(),
  scanScope: vi.fn(),
}));

vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => mocks.toast(...args),
}));

import {
  invalidateTabLoads,
  loadMissingScenes,
} from "@/features/tab/controller";
import { missingTotal } from "@/features/tab/data/sources";
import { sessionState } from "@/features/tab/state/session";

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

async function flush(turns = 10): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionState.performerId = null;
  sessionState.entityType = "performer";
  sessionState.viewState = "";
  sessionState.queryBoxes = [];
  sessionState.entityLinks = 0;

  mocks.getStashBoxes.mockResolvedValue([{ endpoint: ENDPOINT, api_key: "k" }]);
  mocks.readPluginSettings.mockResolvedValue({});
  mocks.countOwned.mockResolvedValue(2);
  mocks.loadTabPage.mockResolvedValue(undefined);
  // A source exists only for an entity the box knows (one stash id).
  mocks.entitySources.mockImplementation((links: unknown[]) =>
    links.length ? [{ endpoint: ENDPOINT, boxId: "st1" }] : []
  );
  mocks.pickEntitySource.mockImplementation(
    (candidates: unknown[]) => candidates[0] ?? null
  );
  invalidateTabLoads();
});

describe("loadMissingScenes", () => {
  it("does not reuse the last pass's owned count when this one fails", async () => {
    mocks.performer.mockResolvedValue({
      stash_ids: [{ endpoint: ENDPOINT, stash_id: "s1" }],
    });
    sessionState.performerId = "1";
    sessionState.entityType = "performer";

    // A successful pass: the source lists 800, the library owns 20.
    mocks.countOwned.mockResolvedValue(20);
    mocks.loadTabPage.mockImplementation(async () => {
      sessionState.tabTotal = 800;
      sessionState.filteredCount = 1;
      sessionState.cachedMissing = [];
    });
    await loadMissingScenes();
    expect(sessionState.tabOwned).toBe(20);
    expect(sessionState.tabOwnedKnown).toBe(true);
    expect(missingTotal()).toBe(780);

    // Same entity, a retry: the page read answers, the count request fails.
    mocks.countOwned.mockRejectedValue(new Error("count down"));
    mocks.loadTabPage.mockImplementation(async () => {
      sessionState.tabTotal = 800;
      sessionState.filteredCount = 1;
      sessionState.cachedMissing = [];
    });
    await loadMissingScenes();

    expect(sessionState.tabOwned).toBe(0);
    expect(sessionState.tabOwnedKnown).toBe(false);
    // The honest reach is the read's own count, not the source's 800.
    expect(missingTotal()).toBe(1);
  });

  it("drops a load whose entity changed underneath it", async () => {
    const localA = deferred<{ stash_ids: unknown[] }>();
    mocks.performer.mockReturnValue(localA.promise);
    mocks.studio.mockResolvedValue({ stash_ids: [] });

    sessionState.performerId = "1";
    sessionState.entityType = "performer";
    const first = loadMissingScenes();
    await flush();

    // The reader moves to studio 2 while performer 1's local read is open.
    sessionState.performerId = "2";
    sessionState.entityType = "studio";
    await loadMissingScenes();
    await flush();

    // The performer's answer arrives last, carrying a source.
    localA.resolve({
      stash_ids: [{ endpoint: ENDPOINT, stash_id: "s1" }],
    });
    await first;
    await flush();

    // The studio is still the entity, with its own (empty) answer: the
    // performer's links and source were not written into it.
    expect(sessionState.performerId).toBe("2");
    expect(sessionState.entityType).toBe("studio");
    expect(sessionState.entityLinks).toBe(0);
    expect(sessionState.queryBoxes).toEqual([]);
    expect(sessionState.viewState).toBe("");
  });
});
