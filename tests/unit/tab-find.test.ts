// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StashBox } from "@/config/boxes";
import { sessionState } from "@/features/tab/state/session";
import {
  buildFindBlock,
  buildIgnoredPerformerPane,
  findEntryBtn,
  findEntryVisible,
  ignoredPerformerHit,
  openPerformerEditor,
  setFindHandlers,
  stopEditWatch,
} from "@/features/tab/find";
import { dpIgnore } from "@/stores/ignore";

const callGQL = vi.fn();
vi.mock("@/api/stash", () => ({
  callGQL: (...args: unknown[]) => callGQL(...args),
}));

const callBoxGQL = vi.fn();
vi.mock("@/api/boxes", () => ({
  callBoxGQL: (...args: unknown[]) => callBoxGQL(...args),
  callBoxSceneList: vi.fn(),
  callBoxPerformerList: vi.fn(),
}));

vi.mock("@/stores/server-store", () => ({
  whenStoreReady: () => Promise.resolve(),
  storeBridge: {},
}));

const renderTabContent = vi.fn();
vi.mock("../../src/features/tab/ui/render", () => ({
  renderTabContent: () => renderTabContent(),
  brandNameForEndpoint: (endpoint: string, fallback?: string) =>
    fallback ?? endpoint,
}));

const loadMissingScenes = vi.fn(() => Promise.resolve());
const loadAndRender = vi.fn();
vi.mock("../../src/features/tab/data/paging", () => ({
  loadMissingScenes: () => loadMissingScenes(),
  loadAndRender: (needed: number) => loadAndRender(needed),
}));

const BOX: StashBox = {
  name: "StashDB",
  endpoint: "https://stashdb.org/graphql",
};

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    id: "box-performer-1",
    name: "Test Performer",
    gender: "FEMALE",
    country: "JP",
    birth_date: "1990-01-01",
    aliases: ["Alias One", "Alias Two", "Alias Three", "Alias Four"],
    images: [{ url: "https://img/1.jpg" }, { url: "https://img/2.jpg" }],
    urls: ["https://example.test/a", "https://example.test/b"],
    scene_count: 12,
    ...overrides,
  };
}

function result(overrides: Record<string, unknown> = {}) {
  return { box: BOX, boxName: "StashDB", candidate: candidate(overrides) };
}

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
  localStorage.clear();
  dpIgnore.reload();
  Object.assign(sessionState, {
    performerId: "1",
    performerName: "Test Performer",
    entityType: "performer",
    allBoxes: [BOX],
    queryBoxes: [BOX],
    performerStashIds: [],
    findOpen: false,
    findState: "idle",
    findResults: [],
    findTerm: "",
    findMessage: "",
    findFailures: [],
    findExpandedKey: "",
    findImageIdx: 0,
    findBusyKey: "",
    findRowMsg: {},
    preferredFallback: false,
    droppedByWindow: 0,
    cachedMissing: [],
    allLoaded: false,
    currentPage: 1,
    perPage: 40,
  });
  setFindHandlers({ toast: vi.fn() });
});

describe("entry visibility", () => {
  it("is offered for a performer without ids, and for a multi-source empty run", () => {
    sessionState.entityType = "performer";
    expect(findEntryVisible("no-ids")).toBe(true);
    expect(findEntryVisible("empty")).toBe(false);
    sessionState.allBoxes = [BOX, { endpoint: "https://other.test/graphql" }];
    expect(findEntryVisible("empty")).toBe(true);
    expect(findEntryVisible("content")).toBe(false);
  });

  it("follows the preferred-source fallback on the content state", () => {
    sessionState.preferredFallback = true;
    expect(findEntryVisible("content")).toBe(true);
    expect(findEntryVisible("no-match")).toBe(true);
  });

  it("is hidden for studios", () => {
    sessionState.entityType = "studio";
    expect(findEntryVisible("no-ids")).toBe(false);
  });

  it("toggles findOpen from the entry button", () => {
    const button = findEntryBtn("sm", "secondary");
    button.click();
    expect(sessionState.findOpen).toBe(true);
    expect(renderTabContent).toHaveBeenCalled();
    button.click();
    expect(sessionState.findOpen).toBe(false);
    expect(sessionState.findState).toBe("idle");
  });
});

describe("the find block", () => {
  it("renders one row per result and expands on click", () => {
    sessionState.findResults = [result()];
    const block = buildFindBlock();

    const row = block.querySelector<HTMLElement>(".sdr-find-item");
    expect(row).not.toBeNull();
    expect(block.querySelector(".sdr-find-input, input")).not.toBeNull();

    row?.querySelector<HTMLElement>(".sdr-find-main")?.click();
    expect(sessionState.findExpandedKey).toBe(
      "https://stashdb.org/graphql:box-performer-1"
    );
    expect(renderTabContent).toHaveBeenCalled();
  });

  it("shows the detail fields and the three actions", () => {
    const entry = result();
    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [entry];

    const block = buildFindBlock();
    const detail = block.querySelector(".sdr-find-detail");
    expect(detail?.textContent).toContain("Gender");
    expect(detail?.textContent).toContain("Female");
    expect(detail?.textContent).toContain("Aliases");
    expect(detail?.querySelectorAll(".sdr-find-link")).toHaveLength(2);
    expect(
      Array.from(
        detail?.querySelectorAll(".sdr-find-actions .sdr-btn") ?? []
      ).map((button) => button.textContent)
    ).toHaveLength(3);
  });

  it("searches the sources and fills the results", async () => {
    callBoxGQL.mockResolvedValue({
      searchPerformer: [candidate({ id: "hit-1" })],
    });
    const block = buildFindBlock();
    const input = block.querySelector<HTMLInputElement>("input");
    if (input) input.value = "Test Performer";
    block.querySelector<HTMLButtonElement>(".sdr-btn")?.click();

    await vi.waitFor(() => expect(sessionState.findState).toBe("done"));
    expect(sessionState.findResults).toHaveLength(1);
    expect(sessionState.findMessage).toBe("");
  });

  it("reports a failed search", async () => {
    callBoxGQL.mockRejectedValue(
      Object.assign(new Error("down"), { sdrKind: "network" })
    );
    const block = buildFindBlock();
    const input = block.querySelector<HTMLInputElement>("input");
    if (input) input.value = "Nobody";
    block.querySelector<HTMLButtonElement>(".sdr-btn")?.click();

    await vi.waitFor(() => expect(sessionState.findState).toBe("fail"));
    expect(sessionState.findMessage).toContain("StashDB");
  });
});

describe("linking from a find result", () => {
  it("writes the id and reports success", async () => {
    callGQL
      .mockResolvedValueOnce({
        findPerformer: {
          id: "1",
          name: "Test Performer",
          stash_ids: [],
          alias_list: [],
          urls: [],
          image_path: "https://img/local.jpg",
        },
      })
      .mockResolvedValueOnce({ performerUpdate: { id: "1" } });

    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [result()];
    const block = buildFindBlock();
    const actions = block.querySelectorAll<HTMLButtonElement>(
      ".sdr-find-actions .sdr-btn"
    );
    // Source, Link, Overwrite — the link action is the second.
    actions[1]?.click();

    await vi.waitFor(() =>
      expect(sessionState.performerStashIds).toHaveLength(1)
    );
    expect(callGQL.mock.calls[1]?.[0]).toContain("performerUpdate");
    expect(
      (
        sessionState.findRowMsg[
          "https://stashdb.org/graphql:box-performer-1"
        ] as { kind?: string } | undefined
      )?.kind
    ).toBe("ok");
  });
});

describe("ignored performers", () => {
  it("finds an ignored hit and restores it", () => {
    dpIgnore.ignorePerformer({
      endpoint: BOX.endpoint,
      stashId: "box-1",
      name: "Test Performer",
    });
    const hit = ignoredPerformerHit([
      { endpoint: BOX.endpoint, stash_id: "box-1" },
    ]);
    expect(hit).not.toBeNull();
    if (!hit) return;

    const pane = buildIgnoredPerformerPane(hit);
    expect(pane.textContent).toContain("ignored on Discover");

    pane.querySelector<HTMLButtonElement>(".sdr-btn")?.click();
    expect(loadAndRender).toHaveBeenCalledWith(40);
    expect(sessionState.allLoaded).toBe(false);
  });

  it("returns null for a performer that is not ignored", () => {
    expect(
      ignoredPerformerHit([{ endpoint: BOX.endpoint, stash_id: "absent" }])
    ).toBeNull();
  });
});

describe("edit watch", () => {
  it("clears an existing interval", () => {
    sessionState._editTimer = setInterval(() => undefined, 1000);
    stopEditWatch();
    expect(sessionState._editTimer).toBeNull();
  });
});

describe("row variants", () => {
  it("shows the linked and has-id badges from the local stash ids", () => {
    sessionState.findResults = [result({ id: "box-performer-1" })];
    sessionState.performerStashIds = [
      { endpoint: BOX.endpoint, stash_id: "box-performer-1" },
    ];
    let block = buildFindBlock();
    expect(block.querySelector(".sdr-find-right")?.textContent).toContain(
      "Linked"
    );

    sessionState.performerStashIds = [
      { endpoint: BOX.endpoint, stash_id: "other-id" },
    ];
    block = buildFindBlock();
    expect(block.querySelector(".sdr-find-right")?.textContent).toContain(
      "Has ID"
    );
  });

  it("renders a placeholder when the source has no image", () => {
    sessionState.findResults = [
      result({ images: [], country: null, gender: null, birth_date: null }),
    ];
    const block = buildFindBlock();
    expect(block.querySelector(".sdr-find-avatar--empty")).not.toBeNull();
    expect(block.querySelector(".sdr-find-meta")?.childNodes.length ?? 0).toBe(
      0
    );
  });
});

describe("detail variants", () => {
  it("handles a sparse candidate", () => {
    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [
      result({
        images: [],
        urls: [],
        aliases: [],
        scene_count: null,
        disambiguation: null,
        height: null,
        country: "Narnia",
        gender: null,
        birth_date: null,
      }),
    ];
    const detail = buildFindBlock().querySelector(".sdr-find-detail");
    expect(detail?.textContent).toContain("No image on the source");
    expect(detail?.querySelector(".sdr-find-links")).toBeNull();
    expect(detail?.textContent).toContain("Narnia");
  });

  it("shows a line-count-free scene badge and disambiguation", () => {
    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [
      result({ scene_count: 7, disambiguation: "The older one" }),
    ];
    const detail = buildFindBlock().querySelector(".sdr-find-detail");
    expect(detail?.textContent).toContain("The older one");
    expect(detail?.querySelector(".sdr-find-badge")?.textContent).toBe("7");
  });
});

describe("search edges", () => {
  it("fails immediately when no source is configured", () => {
    sessionState.allBoxes = [];
    sessionState.queryBoxes = [];
    const block = buildFindBlock();
    block.querySelector<HTMLButtonElement>(".sdr-btn")?.click();
    expect(sessionState.findState).toBe("fail");
    expect(sessionState.findMessage).toBe("no source to search");
  });
});

describe("overwrite", () => {
  it("arms on the first click and writes on the second", async () => {
    callGQL
      .mockResolvedValueOnce({
        findPerformer: {
          id: "1",
          name: "Test Performer",
          stash_ids: [],
          alias_list: ["Old"],
          urls: ["https://old.test"],
          image_path: "",
        },
      })
      .mockResolvedValueOnce({ performerUpdate: { id: "1" } });

    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [result()];
    const actions = buildFindBlock().querySelectorAll<HTMLButtonElement>(
      ".sdr-find-actions .sdr-btn"
    );
    const overwrite = actions[2];
    overwrite?.click();
    expect(overwrite?.getAttribute("data-sdr-armed")).toBe("1");
    overwrite?.click();

    await vi.waitFor(() =>
      expect(sessionState.performerStashIds).toHaveLength(1)
    );
    const update = callGQL.mock.calls[1]?.[1] as {
      input: { alias_list: string[] };
    };
    expect(update.input.alias_list).toContain("Test Performer");
    expect(update.input.alias_list).toContain("Alias One");
  });
});

describe("the edit panel watch", () => {
  it("reports a missing edit button", () => {
    openPerformerEditor();
    expect(sessionState.editWatchMissing).toBe(true);
    expect(renderTabContent).toHaveBeenCalled();
  });

  it("clicks the native edit button and starts watching", () => {
    const edit = document.createElement("button");
    edit.className = "edit btn-primary";
    document.body.appendChild(edit);
    edit.addEventListener("click", () => undefined);

    openPerformerEditor();
    expect(sessionState.editWatching).toBe(true);
    expect(sessionState._editTimer).not.toBeNull();
    stopEditWatch();
    expect(sessionState._editTimer).toBeNull();
  });
});

describe("find block states", () => {
  it("renders the loading, failed and empty notes", () => {
    sessionState.findState = "loading";
    expect(buildFindBlock().textContent).toContain("Searching the sources");

    sessionState.findState = "fail";
    sessionState.findMessage = "boom";
    expect(buildFindBlock().textContent).toContain("Search failed: boom");

    sessionState.findState = "empty";
    expect(buildFindBlock().textContent).toContain(
      "No performer with that name"
    );
  });

  it("falls back to queryBoxes when no box list is loaded", async () => {
    sessionState.allBoxes = [];
    sessionState.queryBoxes = [BOX];
    callBoxGQL.mockResolvedValue({ searchPerformer: [candidate()] });
    const block = buildFindBlock();
    const input = block.querySelector<HTMLInputElement>("input");
    if (input) input.value = "Test";
    block.querySelector<HTMLButtonElement>(".sdr-btn")?.click();
    await vi.waitFor(() => expect(sessionState.findState).toBe("done"));
  });

  it("reports a partial failure as a normal result", async () => {
    sessionState.allBoxes = [BOX, { endpoint: "https://other.test/graphql" }];
    callBoxGQL
      .mockResolvedValueOnce({ searchPerformer: [candidate()] })
      .mockRejectedValueOnce(new Error("down"));
    const block = buildFindBlock();
    const input = block.querySelector<HTMLInputElement>("input");
    if (input) input.value = "Test";
    block.querySelector<HTMLButtonElement>(".sdr-btn")?.click();
    await vi.waitFor(() => expect(sessionState.findState).toBe("done"));
    expect(sessionState.findFailures).toHaveLength(1);
  });
});

describe("action failures", () => {
  it("keeps an error message on the row", async () => {
    callGQL
      .mockResolvedValueOnce({
        findPerformer: {
          id: "1",
          name: "Test Performer",
          stash_ids: [],
          alias_list: [],
          urls: [],
          image_path: "",
        },
      })
      .mockRejectedValueOnce(new Error("write rejected"));

    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [result()];
    const actions = buildFindBlock().querySelectorAll<HTMLButtonElement>(
      ".sdr-find-actions .sdr-btn"
    );
    actions[1]?.click();

    await vi.waitFor(() =>
      expect(
        (
          sessionState.findRowMsg[
            "https://stashdb.org/graphql:box-performer-1"
          ] as { kind?: string } | undefined
        )?.kind
      ).toBe("error")
    );
    expect(sessionState.findBusyKey).toBe("");
  });

  it("uses the selected image when the local performer has none", async () => {
    callGQL
      .mockResolvedValueOnce({
        findPerformer: {
          id: "1",
          name: "Test Performer",
          stash_ids: [],
          alias_list: [],
          urls: [],
          image_path: "",
        },
      })
      .mockResolvedValueOnce({ performerUpdate: { id: "1" } });

    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findImageIdx = 1;
    sessionState.findResults = [result()];
    const block = buildFindBlock();
    block
      .querySelectorAll<HTMLButtonElement>(".sdr-find-actions .sdr-btn")[1]
      ?.click();

    await vi.waitFor(() => expect(callGQL).toHaveBeenCalledTimes(2));
    const update = callGQL.mock.calls[1]?.[1] as { input: { image?: string } };
    expect(update.input.image).toBe("https://img/2.jpg");
  });
});

describe("confirm arming", () => {
  it("reverts after four seconds", () => {
    vi.useFakeTimers();
    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [result()];
    const block = buildFindBlock();
    document.body.appendChild(block);
    const overwrite = block.querySelectorAll<HTMLButtonElement>(
      ".sdr-find-actions .sdr-btn"
    )[2];
    overwrite?.click();
    expect(overwrite?.textContent).toBe("Confirm overwrite?");

    vi.advanceTimersByTime(4000);
    expect(overwrite?.textContent).toBe("Overwrite");
    expect(overwrite?.getAttribute("data-sdr-armed")).toBeNull();
    vi.useRealTimers();
  });
});

describe("edit watch ends", () => {
  it("stops and re-queries once an ID lands", async () => {
    vi.useFakeTimers();
    window.history.replaceState({}, "", "/performers/1");
    callGQL.mockResolvedValue({
      findPerformer: {
        id: "1",
        name: "Test Performer",
        stash_ids: [{ endpoint: BOX.endpoint, stash_id: "box-1" }],
      },
    });
    const edit = document.createElement("button");
    edit.className = "edit btn-primary";
    document.body.appendChild(edit);

    openPerformerEditor();
    await vi.advanceTimersByTimeAsync(2000);

    expect(sessionState._editTimer).toBeNull();
    expect(sessionState.editWatching).toBe(false);
    expect(loadMissingScenes).toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe("photo navigation", () => {
  it("steps through the source images", () => {
    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [result()];
    const detail = buildFindBlock().querySelector(".sdr-find-detail");
    const navs = detail?.querySelectorAll<HTMLButtonElement>(
      ".sdr-find-photo-nav"
    );
    expect(navs).toHaveLength(2);

    navs?.[1]?.click();
    expect(sessionState.findImageIdx).toBe(1);
    expect(detail?.querySelector(".sdr-find-photo-count")?.textContent).toBe(
      "2 / 2"
    );
    navs?.[0]?.click();
    expect(sessionState.findImageIdx).toBe(0);
  });

  it("clamps an out-of-range remembered index", async () => {
    callGQL
      .mockResolvedValueOnce({
        findPerformer: {
          id: "1",
          name: "Test Performer",
          stash_ids: [],
          alias_list: [],
          urls: [],
          image_path: "",
        },
      })
      .mockResolvedValueOnce({ performerUpdate: { id: "1" } });

    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findImageIdx = 99;
    sessionState.findResults = [result()];
    buildFindBlock()
      .querySelectorAll<HTMLButtonElement>(".sdr-find-actions .sdr-btn")[1]
      ?.click();

    await vi.waitFor(() => expect(callGQL).toHaveBeenCalledTimes(2));
    const update = callGQL.mock.calls[1]?.[1] as { input: { image?: string } };
    expect(update.input.image).toBe("https://img/1.jpg");
  });

  it("does nothing without a performer id", () => {
    sessionState.performerId = null;
    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [result()];
    buildFindBlock()
      .querySelectorAll<HTMLButtonElement>(".sdr-find-actions .sdr-btn")[1]
      ?.click();
    expect(callGQL).not.toHaveBeenCalled();
  });
});
