// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StashBox } from "@/config/boxes";
import { sessionState } from "@/features/tab/state/session";
import {
  findEntryVisible,
  ignoredPerformerHit,
  openPerformerEditor,
  setFindHandlers,
  stopEditWatch,
} from "@/features/tab/find";
import {
  FindBlock,
  FindEntryButton,
  IgnoredPerformerPane,
} from "@/features/tab/ui/find-block";
import { dpIgnore } from "@/stores/ignore";

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
// @ts-expect-error -- untyped on purpose
import { createRoot } from "react-dom/client";
// @ts-expect-error -- untyped on purpose
import { act } from "react-dom/test-utils";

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

const renderSpy = vi.fn();

type Root = { render(node: unknown): void; unmount(): void };

let container: HTMLElement;
let root: Root;

function renderUI(element: unknown): void {
  act(() => {
    root.render(element);
  });
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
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
  setFindHandlers({ toast: vi.fn(), render: () => renderSpy() });
  (
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const client = (
    window as unknown as {
      PluginApi: { ReactDOMClient?: unknown };
    }
  ).PluginApi;
  client.ReactDOMClient = {
    createRoot: (element: Element) => createRoot(element),
  };

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
});

describe("entry visibility", () => {
  it("is offered for a performer without ids, and for a multi-source empty run", () => {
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
    renderUI(React.createElement(FindEntryButton, { size: "sm" }));
    (container.querySelector(".sdr-btn") as HTMLElement).click();
    expect(sessionState.findOpen).toBe(true);
    expect(renderSpy).toHaveBeenCalled();
  });
});

describe("the find block", () => {
  it("renders one row per result and expands on click", () => {
    sessionState.findResults = [result()];
    renderUI(React.createElement(FindBlock, null));

    const row = container.querySelector(".sdr-find-item");
    expect(row).not.toBeNull();

    act(() => {
      (row?.querySelector(".sdr-find-main") as HTMLElement).click();
    });
    expect(sessionState.findExpandedKey).toBe(
      "https://stashdb.org/graphql:box-performer-1"
    );
    expect(renderSpy).toHaveBeenCalled();
  });

  it("shows the detail fields and the three actions", () => {
    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [result()];
    renderUI(React.createElement(FindBlock, null));

    const detail = container.querySelector(".sdr-find-detail");
    expect(detail?.textContent).toContain("Female");
    expect(detail?.textContent).toContain("Aliases");
    expect(detail?.querySelectorAll(".sdr-find-link")).toHaveLength(2);
    expect(detail?.querySelectorAll(".sdr-find-actions .sdr-btn")).toHaveLength(
      3
    );
  });

  it("searches the sources and fills the results", async () => {
    callBoxGQL.mockResolvedValue({
      searchPerformer: [candidate({ id: "hit-1" })],
    });
    sessionState.findTerm = "Test Performer";
    renderUI(React.createElement(FindBlock, null));

    act(() => {
      (container.querySelector(".sdr-btn") as HTMLElement).click();
    });
    await flush();

    await vi.waitFor(() => expect(sessionState.findState).toBe("done"));
    expect(sessionState.findResults).toHaveLength(1);
  });

  it("reports a failed search", async () => {
    callBoxGQL.mockRejectedValue(
      Object.assign(new Error("down"), { sdrKind: "network" })
    );
    sessionState.findTerm = "Nobody";
    renderUI(React.createElement(FindBlock, null));
    act(() => {
      (container.querySelector(".sdr-btn") as HTMLElement).click();
    });

    await vi.waitFor(() => expect(sessionState.findState).toBe("fail"));
    expect(sessionState.findMessage).toContain("StashDB");
  });

  it("renders the loading, failed and empty notes", () => {
    sessionState.findState = "loading";
    renderUI(React.createElement(FindBlock, null));
    expect(container.textContent).toContain("Searching the sources");

    sessionState.findState = "fail";
    sessionState.findMessage = "boom";
    renderUI(React.createElement(FindBlock, null));
    expect(container.textContent).toContain("Search failed: boom");

    sessionState.findState = "empty";
    renderUI(React.createElement(FindBlock, null));
    expect(container.textContent).toContain("No performer with that name");
  });
});

describe("row variants", () => {
  it("shows the linked and has-id badges from the local stash ids", () => {
    sessionState.findResults = [result({ id: "box-performer-1" })];
    sessionState.performerStashIds = [
      { endpoint: BOX.endpoint, stash_id: "box-performer-1" },
    ];
    renderUI(React.createElement(FindBlock, null));
    expect(container.querySelector(".sdr-find-right")?.textContent).toContain(
      "Linked"
    );

    sessionState.performerStashIds = [
      { endpoint: BOX.endpoint, stash_id: "other-id" },
    ];
    renderUI(React.createElement(FindBlock, null));
    expect(container.querySelector(".sdr-find-right")?.textContent).toContain(
      "Has ID"
    );
  });

  it("renders a placeholder when the source has no image", () => {
    sessionState.findResults = [
      result({ images: [], country: null, gender: null, birth_date: null }),
    ];
    renderUI(React.createElement(FindBlock, null));
    expect(container.querySelector(".sdr-find-avatar--empty")).not.toBeNull();
    expect(container.querySelector(".sdr-find-meta")).toBeNull();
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
    renderUI(React.createElement(FindBlock, null));
    const detail = container.querySelector(".sdr-find-detail");
    expect(detail?.textContent).toContain("No image on the source");
    expect(detail?.querySelector(".sdr-find-links")).toBeNull();
    expect(detail?.textContent).toContain("Narnia");
  });

  it("shows the scene count and disambiguation", () => {
    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [
      result({ scene_count: 7, disambiguation: "The older one" }),
    ];
    renderUI(React.createElement(FindBlock, null));
    expect(container.textContent).toContain("The older one");
    const badges = Array.from(
      container.querySelectorAll(".sdr-find-badge")
    ).map((badge) => badge.textContent);
    expect(badges).toContain("7");
  });

  it("steps through the source images", () => {
    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [result()];
    renderUI(React.createElement(FindBlock, null));

    const navs = container.querySelectorAll(".sdr-find-photo-nav");
    expect(navs).toHaveLength(2);
    act(() => {
      (navs[1] as HTMLElement).click();
    });
    expect(sessionState.findImageIdx).toBe(1);
    expect(container.querySelector(".sdr-find-photo-count")?.textContent).toBe(
      "2 / 2"
    );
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
    renderUI(React.createElement(FindBlock, null));

    const actions = container.querySelectorAll(".sdr-find-actions .sdr-btn");
    act(() => {
      (actions[1] as HTMLElement).click();
    });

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
    renderUI(React.createElement(FindBlock, null));
    act(() => {
      (
        container.querySelectorAll(
          ".sdr-find-actions .sdr-btn"
        )[1] as HTMLElement
      ).click();
    });

    await vi.waitFor(() =>
      expect(
        (
          sessionState.findRowMsg[
            "https://stashdb.org/graphql:box-performer-1"
          ] as { kind?: string } | undefined
        )?.kind
      ).toBe("error")
    );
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
    renderUI(React.createElement(FindBlock, null));
    act(() => {
      (
        container.querySelectorAll(
          ".sdr-find-actions .sdr-btn"
        )[1] as HTMLElement
      ).click();
    });

    await vi.waitFor(() => expect(callGQL).toHaveBeenCalledTimes(2));
    const update = callGQL.mock.calls[1]?.[1] as { input: { image?: string } };
    expect(update.input.image).toBe("https://img/2.jpg");
  });

  it("does nothing without a performer id", () => {
    sessionState.performerId = null;
    sessionState.findExpandedKey =
      "https://stashdb.org/graphql:box-performer-1";
    sessionState.findResults = [result()];
    renderUI(React.createElement(FindBlock, null));
    act(() => {
      (
        container.querySelectorAll(
          ".sdr-find-actions .sdr-btn"
        )[1] as HTMLElement
      ).click();
    });
    expect(callGQL).not.toHaveBeenCalled();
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
    renderUI(React.createElement(FindBlock, null));
    const overwrite = container.querySelectorAll(
      ".sdr-find-actions .sdr-btn"
    )[2] as HTMLElement;

    act(() => {
      overwrite.click();
    });
    expect(overwrite.textContent).toBe("Confirm overwrite?");
    act(() => {
      overwrite.click();
    });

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

    renderUI(React.createElement(IgnoredPerformerPane, { hit }));
    expect(container.textContent).toContain("ignored on Discover");

    act(() => {
      (container.querySelector(".sdr-btn") as HTMLElement).click();
    });
    expect(loadAndRender).toHaveBeenCalledWith(40);
    expect(sessionState.allLoaded).toBe(false);
  });

  it("returns null for a performer that is not ignored", () => {
    expect(
      ignoredPerformerHit([{ endpoint: BOX.endpoint, stash_id: "absent" }])
    ).toBeNull();
  });
});

describe("the edit panel watch", () => {
  it("reports a missing edit button", () => {
    openPerformerEditor();
    expect(sessionState.editWatchMissing).toBe(true);
    expect(renderSpy).toHaveBeenCalled();
  });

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

  it("clears an existing interval", () => {
    sessionState._editTimer = setInterval(() => undefined, 1000);
    stopEditWatch();
    expect(sessionState._editTimer).toBeNull();
  });
});

describe("search edges", () => {
  it("falls back to queryBoxes when no box list is loaded", async () => {
    sessionState.allBoxes = [];
    sessionState.queryBoxes = [BOX];
    callBoxGQL.mockResolvedValue({ searchPerformer: [candidate()] });
    sessionState.findTerm = "Test";
    renderUI(React.createElement(FindBlock, null));
    act(() => {
      (container.querySelector(".sdr-btn") as HTMLElement).click();
    });
    await vi.waitFor(() => expect(sessionState.findState).toBe("done"));
  });

  it("moves the exact name first", async () => {
    callBoxGQL.mockResolvedValue({
      searchPerformer: [
        candidate({ id: "other", name: "Someone Else" }),
        candidate({ id: "exact", name: "Test Performer" }),
      ],
    });
    sessionState.findTerm = "Test Performer";
    renderUI(React.createElement(FindBlock, null));
    act(() => {
      (container.querySelector(".sdr-btn") as HTMLElement).click();
    });
    await vi.waitFor(() => expect(sessionState.findState).toBe("done"));
    expect(
      (sessionState.findResults[0] as { candidate: { id: string } }).candidate
        .id
    ).toBe("exact");
  });

  it("reports an empty result when no source failed", async () => {
    callBoxGQL.mockResolvedValue({ searchPerformer: [] });
    sessionState.findTerm = "Nobody";
    renderUI(React.createElement(FindBlock, null));
    act(() => {
      (container.querySelector(".sdr-btn") as HTMLElement).click();
    });
    await vi.waitFor(() => expect(sessionState.findState).toBe("empty"));
  });

  it("keeps results when only one source fails", async () => {
    sessionState.allBoxes = [BOX, { endpoint: "https://other.test/graphql" }];
    callBoxGQL
      .mockResolvedValueOnce({ searchPerformer: [candidate()] })
      .mockRejectedValueOnce(new Error("down"));
    sessionState.findTerm = "Test";
    renderUI(React.createElement(FindBlock, null));
    act(() => {
      (container.querySelector(".sdr-btn") as HTMLElement).click();
    });
    await vi.waitFor(() => expect(sessionState.findState).toBe("done"));
    expect(sessionState.findFailures).toHaveLength(1);
  });

  it("fails when no source is configured", () => {
    sessionState.allBoxes = [];
    sessionState.queryBoxes = [];
    sessionState.findTerm = "Test";
    renderUI(React.createElement(FindBlock, null));
    act(() => {
      (container.querySelector(".sdr-btn") as HTMLElement).click();
    });
    expect(sessionState.findState).toBe("fail");
    expect(sessionState.findMessage).toBe("no source to search");
  });
});

describe("entry toggle", () => {
  it("closing resets the find state", () => {
    sessionState.findOpen = true;
    sessionState.findState = "done";
    sessionState.findMessage = "x";
    sessionState.findExpandedKey = "k";
    renderUI(React.createElement(FindEntryButton, null));
    act(() => {
      (container.querySelector(".sdr-btn") as HTMLElement).click();
    });
    expect(sessionState.findOpen).toBe(false);
    expect(sessionState.findState).toBe("idle");
    expect(sessionState.findMessage).toBe("");
    expect(sessionState.findExpandedKey).toBe("");
  });
});

describe("link details", () => {
  it("keeps the local image when the performer has a custom one", async () => {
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
    sessionState.findImageIdx = 1;
    sessionState.findResults = [result()];
    renderUI(React.createElement(FindBlock, null));
    act(() => {
      (
        container.querySelectorAll(
          ".sdr-find-actions .sdr-btn"
        )[1] as HTMLElement
      ).click();
    });

    await vi.waitFor(() => expect(callGQL).toHaveBeenCalledTimes(2));
    const update = callGQL.mock.calls[1]?.[1] as { input: { image?: string } };
    expect(update.input.image).toBeUndefined();
  });

  it("clamps an out-of-range remembered image index", async () => {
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
    renderUI(React.createElement(FindBlock, null));
    act(() => {
      (
        container.querySelectorAll(
          ".sdr-find-actions .sdr-btn"
        )[1] as HTMLElement
      ).click();
    });

    await vi.waitFor(() => expect(callGQL).toHaveBeenCalledTimes(2));
    const update = callGQL.mock.calls[1]?.[1] as { input: { image?: string } };
    expect(update.input.image).toBe("https://img/1.jpg");
  });
});

describe("edit watch other endings", () => {
  it("stops when the performer id disappears", async () => {
    vi.useFakeTimers();
    window.history.replaceState({}, "", "/performers/1");
    const edit = document.createElement("button");
    edit.className = "edit btn-primary";
    document.body.appendChild(edit);
    openPerformerEditor();
    sessionState.performerId = null;
    await vi.advanceTimersByTimeAsync(2000);
    expect(sessionState._editTimer).toBeNull();
    vi.useRealTimers();
  });

  it("stops when the overlay closes without an ID", async () => {
    vi.useFakeTimers();
    window.history.replaceState({}, "", "/performers/1");
    callGQL.mockResolvedValue({
      findPerformer: { id: "1", name: "X", stash_ids: [] },
    });
    const edit = document.createElement("button");
    edit.className = "edit btn-primary";
    document.body.appendChild(edit);
    openPerformerEditor();

    const overlay = document.createElement("div");
    overlay.className = "modal show";
    document.body.appendChild(overlay);
    await vi.advanceTimersByTimeAsync(2000);
    overlay.remove();
    await vi.advanceTimersByTimeAsync(2000);

    expect(sessionState._editTimer).toBeNull();
    expect(sessionState.editWatching).toBe(false);
    vi.useRealTimers();
  });
});
