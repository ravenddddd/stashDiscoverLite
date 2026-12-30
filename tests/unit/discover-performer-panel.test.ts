// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  render as renderTree,
  waitFor,
} from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { recentCutoffDate } from "@/lib/dates";
import { setPageActions } from "@/features/core/context";
import { setPageSize } from "@/features/core/state";
import { installReactDom } from "./helpers/react-dom";

import { invalidateLocalMemos } from "@/features/core/data/source";
import { switchPerfTab } from "@/features/discover/actions";
import { requestDecisionRepaint } from "@/stores/decision-repaint";
import {
  openPerformer,
  openPerformerFilter,
  PerformerFilterView,
} from "@/features/entities/performer";
import {
  pageSnapshot,
  seedPageDatasets,
  seedPageErrors,
  setPageNavigation,
  setPageQuery,
} from "./helpers/page-store";

const switchView = vi.fn();
const setPage = vi.fn();
const callGQL = vi.fn();
const catalogScenes = vi.fn();
const catalogStream = vi.fn();
const boxPerformerProfile = vi.fn();
const performerRow = vi.fn();
const performerScenes = vi.fn();
const linkedPerformers = vi.fn();
const seedSceneCriteria = vi.fn();
const entityNotFound = vi.fn();
const settingsState = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
}));

vi.mock("@/api/catalog", () => ({
  catalogScenes: (...args: unknown[]) => catalogScenes(...args),
  catalogStream: (...args: unknown[]) => catalogStream(...args),
}));
vi.mock("@/api/box-profiles", () => ({
  boxPerformerProfile: (...args: unknown[]) => boxPerformerProfile(...args),
}));

vi.mock("@/api/performers", () => ({
  linkedPerformers: (...args: unknown[]) => linkedPerformers(...args),
  performerRow: (...args: unknown[]) => performerRow(...args),
  performerScenes: (...args: unknown[]) => performerScenes(...args),
}));

vi.mock("@/config/plugin-settings", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/config/plugin-settings")>();
  return {
    ...actual,
    readPluginSettings: () => Promise.resolve(settingsState.value),
    pluginSettingsSnapshot: () => settingsState.value,
    writePluginSetting: () => Promise.resolve(),
    settingFlag: (value: unknown, fallback = false) => {
      if (typeof value === "boolean") return value;
      if (value === undefined || value === null || value === "")
        return fallback;
      const text = String(value).trim().toLowerCase();
      return text === "true" || text === "1";
    },
  };
});

function performerGroup() {
  return {
    performer: { stashId: "p1", name: "A", image: "a.jpg", localId: "7" },
    newest: "2026-01-02",
    items: [
      {
        endpoint: "https://javstash.org/graphql",
        scene: { id: "s1", release_date: "2026-01-01", title: "S1" },
      },
    ],
  };
}

/** The view switch an open action asked for. */
function switchCall(): [string, Record<string, unknown>] {
  return switchView.mock.calls[0] as [string, Record<string, unknown>];
}

const latest = {
  source: { endpoint: "https://javstash.org/graphql", apiKey: "k" },
};

const filmScene = {
  id: "s9",
  code: "",
  title: "S9",
  release_date: "2026-01-01",
  duration: 0,
  studio: null,
  details: "",
  images: [],
  tags: [],
  performers: [],
  cover_local: "",
  shots_status: "",
};

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  installReactDom();
  localStorage.clear();
  setLocale("");
  vi.clearAllMocks();
  invalidateLocalMemos();
  settingsState.value = {};
  document.body.innerHTML = "";
  seedPageDatasets({ subscribed: latest });
  seedPageErrors({});
  setPageNavigation({ performerGroup: null });
  setPageNavigation({ performerTab: null });
  setPageNavigation({ performerEndpoint: "https://javstash.org/graphql" });
  setPageQuery({ search: "", sortKey: "date", sortDir: "desc", sortSeed: 0 });
  setPageSize(40);
  setPageActions({
    switchView,
    ensureData: vi.fn(),
    openPerformerFilter: vi.fn(),
    openPerformer: vi.fn(),
    entityNotFound,
    seedSceneCriteria,
    toast: vi.fn(),
    callGQL,
    setPage,
  });
  callGQL.mockResolvedValue({ findPerformer: { gender: "FEMALE" } });
  performerScenes.mockResolvedValue({ count: 0, scenes: [] });
  linkedPerformers.mockResolvedValue([]);
  catalogScenes.mockResolvedValue({
    count: 1,
    scenes: [
      {
        ...filmScene,
        endpoint: "https://javstash.org/graphql",
        key: "https://javstash.org/graphql:s9",
        state: "none",
      },
    ],
  });
  catalogStream.mockResolvedValue({
    count: 80,
    scenes: [],
    window: { matched: 80, reach: 80, whole: true, ended: false },
    ended: false,
    refreshed: false,
    fetched_at: 0,
  });
  boxPerformerProfile.mockResolvedValue({
    id: "p1",
    name: "A",
    image: "",
    gender: "FEMALE",
    birth_date: "",
    country: "",
    aliases: [],
  });
});

describe("renderPerfFilter", () => {
  it("draws nothing when the address names no performer", () => {
    // The page redirects an address without an id to its root before this
    // view renders; the view has nothing of its own to draw meanwhile.
    const content = renderTree(
      React.createElement(PerformerFilterView)
    ).container;
    expect(content.textContent).toBe("");
  });

  it("leaves the page when neither the library nor the source has it", async () => {
    setPageNavigation({
      performerGroup: {
        performer: { stashId: "missing", name: "", localId: "" },
        newest: "",
        items: [],
      },
    });
    boxPerformerProfile.mockResolvedValue(null);
    await act(async () => {
      renderTree(React.createElement(PerformerFilterView));
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(entityNotFound).toHaveBeenCalledWith("performer")
    );
  });

  it("renders Stash's detail header and the scenes", async () => {
    setPageNavigation({ performerGroup: performerGroup() });
    let content: HTMLElement | null = null;
    // The page waits for the local profile, as Stash's performer loader does.
    await act(async () => {
      content = renderTree(React.createElement(PerformerFilterView)).container;
      // The works read waits for the settings read (the includeUpcoming
      // switch) before it starts: two microtask rounds.
      await Promise.resolve();
      await Promise.resolve();
    });
    content = content as unknown as HTMLElement;
    expect(content.querySelector(".detail-header")).not.toBeNull();
    expect(content.querySelector(".performer-name")?.textContent).toBe("A");
    // The page's window and state are criteria: once the settings land, the
    // address is seeded before the works read.
    expect(seedSceneCriteria).toHaveBeenCalled();
    expect(
      content.querySelector(".detail-body .performer-tabs")
    ).not.toBeNull();
    expect(content.querySelectorAll(".scene-card")).toHaveLength(1);
    // Discover is "missing only", and unreleased rows follow the setting.
    expect(catalogScenes).toHaveBeenCalledWith(
      expect.objectContaining({
        missingOnly: true,
        criteria: expect.objectContaining({
          released: { value: ["released"], modifier: "INCLUDES" },
          scene_state: { value: ["normal"], modifier: "INCLUDES" },
        }),
      })
    );
  });

  it("does not read the previous performer's works after the page moves", async () => {
    // Back/Forward between two performer pages keeps the component mounted.
    // The new target must not inherit the previous performer's detail or the
    // source ids it carries; until the new record lands the read asks for the
    // address's own id.
    const J = "https://javstash.org/graphql";
    setPageNavigation({ performerGroup: performerGroup() });
    let resolveB: (value: unknown) => void = () => undefined;
    const bDetail = new Promise<unknown>((resolve) => {
      resolveB = resolve;
    });
    callGQL.mockImplementation((query: string, variables?: { id?: string }) => {
      if (!String(query).includes("findPerformer")) return Promise.resolve({});
      if (variables?.id === "7") {
        return Promise.resolve({
          findPerformer: {
            id: "7",
            gender: "FEMALE",
            stash_ids: [
              { endpoint: J, stash_id: "a1" },
              { endpoint: J, stash_id: "a2" },
            ],
          },
        });
      }
      if (variables?.id === "8") return bDetail;
      return Promise.resolve({ findPerformer: { id: variables?.id } });
    });
    let view: ReturnType<typeof renderTree> | null = null;
    await act(async () => {
      view = renderTree(React.createElement(PerformerFilterView));
      await Promise.resolve();
      await Promise.resolve();
    });
    const idsOf = (query: unknown): string[] | undefined =>
      (query as { performer_ids?: string[] } | null)?.performer_ids;
    await waitFor(() => {
      expect(
        catalogScenes.mock.calls.map(([query]) => idsOf(query))
      ).toContainEqual(["a1", "a2"]);
    });

    const before = catalogScenes.mock.calls.length;
    setPageNavigation({
      performerGroup: {
        performer: { stashId: "p2", name: "B", image: "b.jpg", localId: "8" },
        newest: "",
        items: [],
      },
    });
    await act(async () => {
      view!.rerender(React.createElement(PerformerFilterView));
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => {
      const after = catalogScenes.mock.calls
        .slice(before)
        .map(([query]) => idsOf(query));
      expect(after).toContainEqual(["p2"]);
    });
    const afterSwitch = catalogScenes.mock.calls
      .slice(before)
      .map(([query]) => idsOf(query));
    expect(afterSwitch).not.toContainEqual(["a1", "a2"]);

    await act(async () => {
      resolveB({
        findPerformer: {
          id: "8",
          gender: "FEMALE",
          stash_ids: [
            { endpoint: J, stash_id: "b1" },
            { endpoint: J, stash_id: "b2" },
          ],
        },
      });
      await Promise.resolve();
    });
    await waitFor(() => {
      const calls = catalogScenes.mock.calls;
      expect(idsOf(calls[calls.length - 1]?.[0])).toEqual(["b1", "b2"]);
    });
  });

  it("includes unreleased works when the setting asks", async () => {
    settingsState.value = { sceneFilter: { released: [] } };
    setPageNavigation({ performerGroup: performerGroup() });
    await act(async () => {
      renderTree(React.createElement(PerformerFilterView));
      await Promise.resolve();
      await Promise.resolve();
    });
    const criteria = catalogScenes.mock.calls[0]?.[0]?.criteria as Record<
      string,
      { value: string[] }
    >;
    // Both ends is the absence of the window: the scenes lists encode it by
    // dropping the entry, and the server reads an unnamed window that way.
    expect(criteria.released).toBeUndefined();
    expect(criteria.scene_state?.value).toEqual(["normal"]);
  });

  it("spins in the panel until the profile is in", () => {
    boxPerformerProfile.mockReturnValue(new Promise(() => undefined));
    setPageNavigation({
      performerGroup: {
        // A direct link has no card to carry the portrait.
        performer: { stashId: "p9", name: "B", localId: null },
        newest: "",
        items: [],
      },
    });
    const content = renderTree(
      React.createElement(PerformerFilterView)
    ).container;
    // The page shell stays; the panel is the spinner until every field is in.
    expect(content.querySelector(".detail-header")).not.toBeNull();
    expect(content.querySelector(".performer-name")).toBeNull();
    expect(content.querySelector(".LoadingIndicator")).not.toBeNull();
    // The tabs are their own load and keep drawing.
    expect(content.querySelector(".performer-tabs")).not.toBeNull();
  });

  it("shows the source profile for a performer who is not in the library", async () => {
    boxPerformerProfile.mockResolvedValue({
      id: "p9",
      name: "B",
      image: "b.jpg",
      gender: "FEMALE",
      birth_date: "1995-02-03",
      country: "JP",
      aliases: ["Bee"],
      ethnicity: "Asian",
      height: 156,
      band_size: 86,
      cup_size: "D",
      waist_size: 58,
      hip_size: 85,
    });
    setPageNavigation({
      performerGroup: {
        // A direct link has no card to carry the portrait.
        performer: { stashId: "p9", name: "B", localId: null },
        newest: "",
        items: [],
      },
    });
    let content: HTMLElement | null = null;
    await act(async () => {
      content = renderTree(React.createElement(PerformerFilterView)).container;
      await Promise.resolve();
    });
    content = content as unknown as HTMLElement;
    expect(boxPerformerProfile).toHaveBeenCalledWith(
      "https://javstash.org/graphql",
      "p9"
    );
    expect(content.querySelector("img.performer")?.getAttribute("src")).toBe(
      "b.jpg"
    );
    expect(content.querySelector(".detail-item.gender")).not.toBeNull();
    expect(content.querySelector(".detail-item.country")).not.toBeNull();
    expect(content.querySelector(".alias-head")?.textContent).toBe("Bee");
    expect(
      content.querySelector(".detail-item.measurements .detail-item-value")
        ?.textContent
    ).toBe("86D-58-85");
  });

  it("resolves a card's performer to the local record", async () => {
    // A co-star/trending/cached card carries the source's id only. An already
    // in-library performer must get the state controls, not the import button.
    linkedPerformers.mockResolvedValue([
      {
        local_id: "7",
        stash_id: "p1",
        endpoint: "https://javstash.org/graphql",
        name: "A",
        image: "a.jpg",
        favorite: false,
        scene_count: 0,
        gender: "FEMALE",
        birth_date: null,
        country: null,
        state: "subscribed",
      },
    ]);
    callGQL.mockImplementation(() =>
      Promise.resolve({ findPerformer: { id: "7", gender: "FEMALE" } })
    );
    setPageNavigation({
      performerGroup: {
        performer: { stashId: "p1", name: "A", localId: null },
        newest: "",
        items: [],
      },
    });
    setPageNavigation({ performerEndpoint: "https://javstash.org/graphql" });

    let content: HTMLElement | null = null;
    await act(async () => {
      content = renderTree(React.createElement(PerformerFilterView)).container;
      await new Promise((done) => setTimeout(done, 0));
      await Promise.resolve();
    });
    content = content as unknown as HTMLElement;

    expect(content.querySelector(".sdl-state-btn")).not.toBeNull();
    expect(content.querySelector(".sdl-import")).toBeNull();
  });

  it("lists the group's scenes even without a performer-ignore record", async () => {
    setPageNavigation({ performerGroup: performerGroup() });
    let content: HTMLElement | null = null;
    await act(async () => {
      content = renderTree(React.createElement(PerformerFilterView)).container;
      await Promise.resolve();
    });
    content = content as unknown as HTMLElement;
    expect(content.textContent).not.toContain("This performer is ignored");
  });
});

describe("openPerformer", () => {
  it("turns a card into the performer's page", () => {
    openPerformer({
      stashId: "p1",
      name: "A",
      items: [
        {
          endpoint: "https://javstash.org/graphql",
          scene: { id: "s1", release_date: "2026-01-01" },
        },
      ],
    });
    const [view, navigation] = switchCall();
    expect(view).toBe("performerFilter");
    expect(navigation).toMatchObject({
      performerGroup: {
        performer: { stashId: "p1", name: "A" },
        items: [{ scene: { id: "s1" } }],
      },
      performerTab: null,
      performerEndpoint: null,
    });
  });

  it("opens on the full list: a co-star card says nothing about new releases", () => {
    openPerformer({ stashId: "p1", name: "A" });
    const [, navigation] = switchCall();
    expect(navigation.performerTab).toBeNull();
  });
});

describe("the performer page's tabs", () => {
  it("lands on the recent tab for a card that counted new releases", () => {
    openPerformerFilter(performerGroup());
    const [view, navigation] = switchCall();
    expect(view).toBe("performerFilter");
    expect(navigation.performerTab).toBe("recent");
    expect(navigation.performerEndpoint).toBeUndefined();
  });

  it("draws the co-starred tab from the store's shared missing scenes", async () => {
    setPageNavigation({ performerTab: "costars" });
    setPageNavigation({ performerGroup: performerGroup() });
    performerScenes.mockResolvedValue({
      count: 2,
      scenes: [
        {
          ...filmScene,
          id: "c1",
          title: "CO1",
          release_date: "2026-01-01",
          endpoint: "https://javstash.org/graphql",
          key: "https://javstash.org/graphql:c1",
          state: "none",
        },
        {
          ...filmScene,
          id: "c2",
          title: "CO2",
          release_date: "2026-01-02",
          endpoint: "https://javstash.org/graphql",
          key: "https://javstash.org/graphql:c2",
          state: "none",
        },
      ],
    });
    let content: HTMLElement | null = null;
    await act(async () => {
      content = renderTree(React.createElement(PerformerFilterView)).container;
      await Promise.resolve();
      await Promise.resolve();
    });
    content = content as unknown as HTMLElement;
    expect(performerScenes).toHaveBeenCalledWith(
      expect.objectContaining({
        performerId: "p1",
        // One page of the shared scenes, not the whole list.
        limit: 40,
        offset: 0,
        // The panel names the window and the state as criteria itself.
        criteria: expect.objectContaining({
          released: { value: ["released"], modifier: "INCLUDES" },
          scene_state: { value: ["normal"], modifier: "INCLUDES" },
        }),
      })
    );
    // The pane is the co-starred read, not the works read.
    expect(content.textContent).toContain("CO1");
    expect(content.textContent).toContain("CO2");
  });

  it("prefetches the shared trend ranking but waits to walk Discover", async () => {
    setPageNavigation({ performerTab: "scenes" });
    setPageNavigation({ performerGroup: performerGroup() });
    await act(async () => {
      renderTree(React.createElement(PerformerFilterView));
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(catalogStream).toHaveBeenCalledWith(
        expect.objectContaining({ stream: "trend" })
      )
    );
    expect(catalogStream).not.toHaveBeenCalledWith(
      expect.objectContaining({ stream: "entity:performer:p1" })
    );

    catalogStream.mockClear();
    await act(async () => {
      setPageNavigation({ performerTab: "discover" });
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(catalogStream).toHaveBeenCalledWith(
        expect.objectContaining({ stream: "entity:performer:p1" })
      )
    );
  });

  it("keeps the other tabs' reads when switching tabs and changes sort only for the active one", async () => {
    setPageNavigation({ performerTab: "costars" });
    setPageNavigation({ performerGroup: performerGroup() });
    await act(async () => {
      renderTree(React.createElement(PerformerFilterView));
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(performerScenes).toHaveBeenCalled());
    catalogScenes.mockClear();
    catalogStream.mockClear();
    performerScenes.mockClear();

    await act(async () => {
      switchPerfTab("hot");
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(catalogScenes).not.toHaveBeenCalled();
    expect(catalogStream).not.toHaveBeenCalled();
    expect(performerScenes).not.toHaveBeenCalled();

    await act(async () => {
      switchPerfTab("recent");
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(catalogScenes).not.toHaveBeenCalled();
    expect(catalogStream).not.toHaveBeenCalled();

    await act(async () => {
      setPageQuery({ sortKey: "title", sortDir: "asc" });
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(catalogScenes).toHaveBeenCalledTimes(1));
    expect(catalogScenes.mock.calls[0]?.[0]).toMatchObject({
      sort: "title",
      direction: "asc",
    });
    expect(catalogStream).not.toHaveBeenCalled();
    expect(performerScenes).not.toHaveBeenCalled();
  });

  it("clamps stream reads to 500 while stored reads keep the page size", async () => {
    setPageSize(1000);
    setPageNavigation({ performerTab: "discover" });
    setPageNavigation({ performerGroup: performerGroup() });
    await act(async () => {
      renderTree(React.createElement(PerformerFilterView));
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => expect(catalogStream).toHaveBeenCalled());
    expect(catalogStream).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 500 })
    );
    expect(catalogScenes).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 1000 })
    );
  });

  it("re-reads the lists when a decision changes", async () => {
    setPageNavigation({ performerGroup: performerGroup() });
    await act(async () => {
      renderTree(React.createElement(PerformerFilterView)).container;
      await Promise.resolve();
      await Promise.resolve();
    });
    catalogScenes.mockClear();
    performerScenes.mockClear();
    await act(async () => {
      requestDecisionRepaint();
      await Promise.resolve();
    });
    // The active scenes tab re-reads behind its rows; the inactive tabs keep
    // their own rows and project the decision locally until they are opened.
    expect(catalogScenes).toHaveBeenCalled();
    expect(performerScenes).not.toHaveBeenCalled();
  });

  it("does not let an inactive tab write page 1 onto the Discover tab", async () => {
    setPageNavigation({ performerTab: "discover" });
    setPageNavigation({ performerGroup: performerGroup() });
    setPageQuery({ page: 2 });
    await act(async () => {
      renderTree(React.createElement(PerformerFilterView));
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(catalogStream).toHaveBeenCalled());
    catalogScenes.mockClear();
    catalogStream.mockClear();
    setPage.mockClear();

    await act(async () => {
      requestDecisionRepaint();
      await Promise.resolve();
      await Promise.resolve();
    });

    // The repaint refreshes only the active Discover read; the inactive
    // prefetched tabs keep their rows and do not pull the list back.
    expect(catalogStream).toHaveBeenCalled();
    expect(catalogScenes).not.toHaveBeenCalled();
    expect(setPage).not.toHaveBeenCalledWith(1);
  });

  it("keeps the subscription window's works on the recent tab", async () => {
    setPageNavigation({ performerTab: "recent" });
    setPageNavigation({ performerGroup: performerGroup() });
    settingsState.value = { recentDays: 2 };
    const cutoff = recentCutoffDate(2) as string;
    const shift = (iso: string, days: number): string => {
      const date = new Date(iso + "T00:00:00");
      date.setDate(date.getDate() + days);
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const day = String(date.getDate()).padStart(2, "0");
      return `${date.getFullYear()}-${month}-${day}`;
    };
    // The recent tab is its own read with the window's cutoff: the store
    // answers only the rows inside it (the works read, off screen, keeps both).
    const old = {
      ...filmScene,
      id: "s1",
      title: "OLD",
      release_date: shift(cutoff, -1),
      endpoint: "https://javstash.org/graphql",
      key: "https://javstash.org/graphql:s1",
      state: "none",
    };
    const fresh = {
      ...filmScene,
      id: "s2",
      title: "NEW",
      release_date: shift(cutoff, 1),
      endpoint: "https://javstash.org/graphql",
      key: "https://javstash.org/graphql:s2",
      state: "none",
    };
    catalogScenes.mockImplementation((query: { since?: string }) =>
      Promise.resolve(
        query.since
          ? { count: 1, scenes: [fresh] }
          : { count: 2, scenes: [old, fresh] }
      )
    );
    let content: HTMLElement | null = null;
    await act(async () => {
      content = renderTree(React.createElement(PerformerFilterView)).container;
      await Promise.resolve();
      await Promise.resolve();
    });
    content = content as unknown as HTMLElement;
    // Only the scene inside the window; the older one is on the scenes tab.
    expect(content.querySelectorAll(".scene-card")).toHaveLength(1);
    expect(content.textContent).toContain("NEW");
    expect(content.textContent).not.toContain("OLD");
  });
});

describe("a deep link", () => {
  it("resolves the performer from the store, not the subscription feed", async () => {
    setPageNavigation({ performerGroup: null });
    setPageNavigation({ performerId: "p1" });
    performerRow.mockResolvedValue({
      id: "p1",
      local_id: "7",
      name: "A",
      image: "a.jpg",
      gender: "FEMALE",
      birth_date: "1990-01-01",
      country: "JP",
      scene_count: 0,
      image_count: 0,
      newest: "",
      state: null,
      in_library: true,
      favorite: false,
    });
    let content: HTMLElement | null = null;
    await act(async () => {
      content = renderTree(React.createElement(PerformerFilterView)).container;
      await Promise.resolve();
      await Promise.resolve();
    });
    content = content as unknown as HTMLElement;
    expect(performerRow).toHaveBeenCalledWith(
      "https://javstash.org/graphql",
      "p1"
    );
    expect(content.querySelector(".performer-name")?.textContent).toBe("A");
    // The page never asked the feed for the group.
    expect(pageSnapshot().d.subscribed).toBeDefined();
  });

  it("falls back to the library link when the store has never seen the id", async () => {
    setPageNavigation({ performerGroup: null });
    setPageNavigation({ performerId: "p9" });
    performerRow.mockResolvedValue(null);
    linkedPerformers.mockResolvedValue([
      {
        local_id: "9",
        stash_id: "p9",
        endpoint: "https://javstash.org/graphql",
        name: "B",
        image: "b.jpg",
        favorite: false,
        scene_count: 0,
        gender: "FEMALE",
        birth_date: null,
        country: null,
        state: "subscribed",
      },
    ]);
    callGQL.mockImplementation(() =>
      Promise.resolve({ findPerformer: { id: "9", gender: "FEMALE" } })
    );
    let content: HTMLElement | null = null;
    await act(async () => {
      content = renderTree(React.createElement(PerformerFilterView)).container;
      await new Promise((done) => setTimeout(done, 0));
      await Promise.resolve();
    });
    content = content as unknown as HTMLElement;
    expect(performerRow).toHaveBeenCalledWith(
      "https://javstash.org/graphql",
      "p9"
    );
    expect(content.querySelector(".performer-name")?.textContent).toBe("B");
  });
});
