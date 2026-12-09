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
  read: vi.fn(),
  entitySources: vi.fn(),
  pickEntitySource: vi.fn(),
  repaint: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/features/discover-tab/data/runtime", () => ({
  requestTabRepaint: () => mocks.repaint(),
}));

vi.mock("@/features/discover-tab/data/local", () => ({
  LOCAL_LOADERS: {
    performer: mocks.performer,
    studio: mocks.studio,
    tag: mocks.tag,
  },
  loadLocalPerformer: mocks.performer,
}));

vi.mock("@/data/source-rows", () => ({
  getStashBoxes: () => mocks.getStashBoxes(),
}));

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () => mocks.readPluginSettings(),
  settingFlag: (value: unknown, fallback = false) =>
    typeof value === "boolean" ? value : fallback,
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
  retryLoad,
} from "@/features/discover-tab/controller";
import { sessionState } from "@/features/discover-tab/state/session";

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/** An empty page; a window whose reach this test controls. */
function page(reach = 0): Record<string, unknown> {
  return {
    items: [],
    count: 0,
    window: { matched: reach, reach, whole: true, ended: true },
    ended: true,
    refreshed: false,
    fetchedAt: 1,
    owned: null,
  };
}

async function flush(turns = 10): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/");
  sessionState.performerId = null;
  sessionState.entityType = "performer";
  sessionState.viewState = "";
  sessionState.queryBoxes = [];
  sessionState.entityLinks = 0;
  sessionState.criteria = [];

  mocks.getStashBoxes.mockResolvedValue([{ endpoint: ENDPOINT, api_key: "k" }]);
  mocks.readPluginSettings.mockResolvedValue({});
  mocks.read.mockResolvedValue(page(0));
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

  it("retries the page that failed instead of restarting at page 1", async () => {
    sessionState.performerId = "1";
    sessionState.entityType = "performer";
    sessionState.currentPage = 5;
    sessionState.loadError = "boom";
    sessionState.pageLoading = false;
    sessionState.filteredCount = 200;
    sessionState.queryBoxes = [{ endpoint: ENDPOINT, name: "Box" }];
    sessionState.boxStashIds = { [ENDPOINT]: ["s1"] };
    mocks.read.mockResolvedValue(page(200));

    await retryLoad();

    expect(mocks.read.mock.calls.map(([readPage]) => readPage)).toEqual([5]);
    expect(sessionState.currentPage).toBe(5);
    expect(sessionState.loadError).toBe("");
  });

  it("opens a cleared list cleared, not from the saved defaults", async () => {
    // A bare `c=` marker is the reader clearing the list; the settings must
    // not be seeded back over it (the Discover lists keep it the same way).
    window.history.replaceState({}, "", "/?tab=discover&c=");
    mocks.performer.mockResolvedValue({
      stash_ids: [{ endpoint: ENDPOINT, stash_id: "s1" }],
    });
    sessionState.performerId = "1";
    sessionState.entityType = "performer";

    await loadMissingScenes();
    await flush();

    expect(sessionState.criteria).toEqual([""]);
    expect(sessionState.releasedOnly).toBe(false);
    // Every state is not a shape the one-value control can draw: it freezes
    // on the saved default instead of disappearing.
    expect(sessionState.sceneState).toBe("normal");
    expect(sessionState.sceneStateFrozen).toBe(true);
    expect(sessionState.includeOwned).toBe(true);
  });
});
