// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  applySceneFilter,
  entityNotFound,
  openEntitySource,
  setIncludeUpcoming,
  setPerformerFilter,
  setSearchBy,
  setSourceEndpoint,
  switchPerfTab,
  switchView,
  switchStudioTab,
  switchTagTab,
} from "@/features/discover/page";
import {
  endpointFromSearch,
  entityPathWithoutId,
  parseAddress,
  pathForView,
  performerIdFromPath,
  performerTabFromPath,
  studioIdFromPath,
  studioTabFromPath,
  tagIdFromPath,
  tagTabFromPath,
  viewFromPath,
  viewHref,
} from "@/features/discover/address";
import { isDiscoverPath } from "@/features/discover/address";
import { filterFromPage } from "@/features/filter/host";
import { setPageActions } from "@/features/core/context";
import { usePageStore } from "@/features/core/state";
import {
  pageSnapshot,
  seedPageDatasets,
  setPageNavigation,
  setPageQuery,
} from "./helpers/page-store";

describe("the Discover page's address", () => {
  it("knows the page and its views, with or without a base path", () => {
    expect(isDiscoverPath("/plugins/stashDiscoverLite")).toBe(true);
    expect(isDiscoverPath("/plugins/stashDiscoverLite/")).toBe(true);
    expect(isDiscoverPath("/plugins/stashDiscoverLite/scenes")).toBe(true);
    expect(isDiscoverPath("/stash/plugins/stashDiscoverLite/overview")).toBe(
      true
    );
    expect(isDiscoverPath("/scenes/123")).toBe(false);
    expect(isDiscoverPath("/plugins/stashDiscoverLiteExtra")).toBe(false);
  });

  it("reads a view from the path", () => {
    expect(viewFromPath("/plugins/stashDiscoverLite")).toBe("overview");
    expect(viewFromPath("/plugins/stashDiscoverLite/")).toBe("overview");
    expect(viewFromPath("/plugins/stashDiscoverLite/latest")).toBe("overview");
    expect(viewFromPath("/plugins/stashDiscoverLite/settings")).toBe(
      "settings"
    );
    expect(viewFromPath("/plugins/stashDiscoverLite/downloads")).toBe(
      "downloads"
    );
  });

  it("gives a view a clean address, for a link opened elsewhere", () => {
    // The page drops its filters when the view changes, so the link carries
    // the view alone; a mode view names its mode in the query.
    expect(viewHref("newest")).toContain(
      "/plugins/stashDiscoverLite/scenes?mode=newest"
    );
    expect(viewHref("performers")).toContain(
      "/plugins/stashDiscoverLite/performers"
    );
    expect(viewHref("performers", "mode=local")).toContain(
      "/plugins/stashDiscoverLite/performers?mode=local"
    );
    expect(viewHref("overview")).toContain("/plugins/stashDiscoverLite");
    expect(viewHref("settings")).toContain(
      "/plugins/stashDiscoverLite/settings"
    );
    expect(viewHref("downloads")).toContain(
      "/plugins/stashDiscoverLite/downloads"
    );
  });

  it("opens the scenes tab by mode; old list paths are gone", () => {
    window.history.replaceState(
      {},
      "",
      "/plugins/stashDiscoverLite/scenes?mode=trending"
    );
    expect(
      viewFromPath("/plugins/stashDiscoverLite/scenes", window.location.search)
    ).toBe("trending");
    window.history.replaceState({}, "", "/plugins/stashDiscoverLite/scenes");
    expect(viewFromPath("/plugins/stashDiscoverLite/scenes")).toBe("cached");
    window.history.replaceState(
      {},
      "",
      "/plugins/stashDiscoverLite/scenes?mode=cached"
    );
    expect(
      viewFromPath("/plugins/stashDiscoverLite/scenes", window.location.search)
    ).toBe("cached");
    // The lists have one address now; an old path is just unknown.
    expect(viewFromPath("/plugins/stashDiscoverLite/newest")).toBe("overview");
  });

  it("opens the last scenes mode from the scenes tab", () => {
    setPageNavigation({ view: "trending" });
    setPageNavigation({ scenesMode: "trending" });
    switchView("scenes");
    expect(pageSnapshot().view).toBe("trending");
    // The next test's tab switch resolves its address against this one.
    window.history.replaceState({}, "", "/");
  });

  it("tolerates a deployment prefix", () => {
    expect(viewFromPath("/stash/plugins/stashDiscoverLite/settings")).toBe(
      "settings"
    );
  });

  it("falls back to the overview for an unknown segment", () => {
    expect(viewFromPath("/plugins/stashDiscoverLite/nope")).toBe("overview");
    expect(viewFromPath("/elsewhere")).toBe("overview");
  });

  it("sends an entity path with no id to the overview", () => {
    // An entity page opens on the id the address names; without one the path
    // names nothing, and the page rewrites the address to its root.
    expect(viewFromPath("/plugins/stashDiscoverLite/performer")).toBe(
      "overview"
    );
    expect(viewFromPath("/plugins/stashDiscoverLite/studio/")).toBe("overview");
    expect(viewFromPath("/plugins/stashDiscoverLite/tag/%E0%A4%A")).toBe(
      "overview"
    );
    expect(entityPathWithoutId("/plugins/stashDiscoverLite/tag")).toBe(true);
    expect(entityPathWithoutId("/plugins/stashDiscoverLite/tag/x")).toBe(false);
    expect(entityPathWithoutId("/plugins/stashDiscoverLite/performers")).toBe(
      false
    );
  });

  it("routes one performer to a page of their own", () => {
    expect(viewFromPath("/plugins/stashDiscoverLite/performer/abc")).toBe(
      "performerFilter"
    );
    expect(
      performerIdFromPath("/plugins/stashDiscoverLite/performer/abc")
    ).toBe("abc");
    expect(performerIdFromPath("/plugins/stashDiscoverLite/performers")).toBe(
      null
    );
    setPageNavigation({
      performerGroup: { performer: { stashId: "abc" }, items: [] },
    });
    setPageNavigation({ performerEndpoint: null });
    expect(pathForView("performerFilter")).toBe(
      "/plugins/stashDiscoverLite/performer/abc"
    );
    setPageNavigation({ performerEndpoint: "https://javstash.org/graphql" });
    expect(pathForView("performerFilter")).toBe(
      "/plugins/stashDiscoverLite/performer/abc?endpoint=https%3A%2F%2Fjavstash.org%2Fgraphql"
    );
    expect(
      endpointFromSearch("?endpoint=https%3A%2F%2Fjavstash.org%2Fgraphql")
    ).toBe("https://javstash.org/graphql");
  });

  it("builds the address for a view", () => {
    expect(pathForView("overview")).toBe("/plugins/stashDiscoverLite");
    expect(pathForView("subscribed")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=subscribed"
    );
  });

  it("opens the cached lists on a bare address", () => {
    // A link with no mode names the store's cached rows, not the feed.
    const scenes = parseAddress("/plugins/stashDiscoverLite/scenes", "");
    expect(scenes.view).toBe("cached");
    expect(scenes.mode).toBe("cached");
    const performers = parseAddress(
      "/plugins/stashDiscoverLite/performers",
      ""
    );
    expect(performers.performers?.source).toBe("cached");
    // The tab's own link goes through the same codec: unset names the default.
    setPageNavigation({ scenesMode: "" });
    expect(viewHref("scenes")).toContain("mode=cached");
  });

  it("carries the cached list's page and source", () => {
    // The cached list reads a window from the store like the source lists, so
    // its page rides in the address; its read is still one source's rows, so
    // the address names that source too.
    setPageNavigation({ view: "cached" });
    setPageQuery({ page: 2 });
    setPageNavigation({ sourceEndpoint: "https://stashdb.org/graphql" });
    const url = pathForView("cached");
    expect(url).toContain("mode=cached");
    expect(url).toContain("p=2");
    expect(url).toContain("endpoint=");
    setPageQuery({ page: 1 });
  });

  it("keeps the performer tab in the path, as Stash's own page does", () => {
    setPageNavigation({
      performerGroup: { performer: { stashId: "abc" }, items: [] },
    });
    setPageNavigation({ performerEndpoint: null });
    setPageNavigation({ performerTab: "recent" });
    expect(pathForView("performerFilter")).toBe(
      "/plugins/stashDiscoverLite/performer/abc/recent"
    );
    expect(
      performerTabFromPath("/plugins/stashDiscoverLite/performer/abc/recent")
    ).toBe("recent");
    expect(
      performerTabFromPath("/plugins/stashDiscoverLite/performer/abc")
    ).toBeNull();
    // The source-walking tab the performer page added.
    setPageNavigation({ performerTab: "discover" });
    expect(pathForView("performerFilter")).toBe(
      "/plugins/stashDiscoverLite/performer/abc/discover"
    );
    expect(
      performerTabFromPath("/plugins/stashDiscoverLite/performer/abc/discover")
    ).toBe("discover");
    // Only the tabs this page has.
    expect(
      performerTabFromPath("/plugins/stashDiscoverLite/performer/abc/nope")
    ).toBeNull();
  });

  it("switches the tab and names it in the address", () => {
    setPageNavigation({
      performerGroup: { performer: { stashId: "abc" }, items: [] },
    });
    setPageNavigation({ performerEndpoint: null });
    setPageNavigation({ performerTab: null });
    switchPerfTab("scenes");
    expect(pageSnapshot().performerTab).toBe("scenes");
    expect(window.location.pathname).toBe(
      "/plugins/stashDiscoverLite/performer/abc/scenes"
    );
    // An unknown key is not a tab.
    switchPerfTab("nope");
    expect(pageSnapshot().performerTab).toBe("scenes");
  });

  it("sorts the hot tab by the ranking and restores the previous sort", () => {
    setPageNavigation({
      performerGroup: { performer: { stashId: "abc" }, items: [] },
    });
    setPageNavigation({ performerEndpoint: null });
    setPageNavigation({ performerTab: null });
    setPageQuery({ sortKey: "title" });
    setPageQuery({ sortDir: "asc" });
    switchPerfTab("hot");
    expect(pageSnapshot().sortKey).toBe("hot");
    expect(pageSnapshot().sortDir).toBe("desc");
    switchPerfTab("scenes");
    expect(pageSnapshot().sortKey).toBe("title");
    expect(pageSnapshot().sortDir).toBe("asc");
  });

  it("routes one studio to a page of its own", () => {
    // The earlier tab test left the document at a performer path; a real app
    // has <base href="/">, jsdom keeps the last replaceState.
    window.history.replaceState({}, "", "/");
    expect(viewFromPath("/plugins/stashDiscoverLite/studio/abc")).toBe(
      "studioFilter"
    );
    expect(studioIdFromPath("/plugins/stashDiscoverLite/studio/abc")).toBe(
      "abc"
    );
    expect(studioIdFromPath("/plugins/stashDiscoverLite/studios")).toBeNull();
    setPageNavigation({ studioId: "abc" });
    setPageNavigation({ studioEndpoint: null });
    setPageNavigation({ studioTab: null });
    expect(pathForView("studioFilter")).toBe(
      "/plugins/stashDiscoverLite/studio/abc"
    );
    setPageNavigation({ studioEndpoint: "https://javstash.org/graphql" });
    expect(pathForView("studioFilter")).toBe(
      "/plugins/stashDiscoverLite/studio/abc?endpoint=https%3A%2F%2Fjavstash.org%2Fgraphql"
    );
  });

  it("keeps the studio tab in the path and switches it", () => {
    window.history.replaceState({}, "", "/");
    setPageNavigation({ studioId: "abc" });
    setPageNavigation({ studioEndpoint: null });
    setPageNavigation({ studioTab: null });
    switchStudioTab("recent");
    expect(pageSnapshot().studioTab).toBe("recent");
    expect(window.location.pathname).toBe(
      "/plugins/stashDiscoverLite/studio/abc/recent"
    );
    expect(
      studioTabFromPath("/plugins/stashDiscoverLite/studio/abc/recent")
    ).toBe("recent");
    expect(
      studioTabFromPath("/plugins/stashDiscoverLite/studio/abc")
    ).toBeNull();
    expect(
      studioTabFromPath("/plugins/stashDiscoverLite/studio/abc/nope")
    ).toBeNull();
    switchStudioTab("nope");
    expect(pageSnapshot().studioTab).toBe("recent");
  });

  it("routes one tag to a page of its own", () => {
    window.history.replaceState({}, "", "/");
    expect(viewFromPath("/plugins/stashDiscoverLite/tag/abc")).toBe(
      "tagFilter"
    );
    expect(tagIdFromPath("/plugins/stashDiscoverLite/tag/abc")).toBe("abc");
    expect(tagIdFromPath("/plugins/stashDiscoverLite/tags")).toBeNull();
    setPageNavigation({ tagId: "abc" });
    setPageNavigation({ tagEndpoint: null });
    setPageNavigation({ tagTab: null });
    expect(pathForView("tagFilter")).toBe("/plugins/stashDiscoverLite/tag/abc");
    setPageNavigation({ tagEndpoint: "https://javstash.org/graphql" });
    expect(pathForView("tagFilter")).toBe(
      "/plugins/stashDiscoverLite/tag/abc?endpoint=https%3A%2F%2Fjavstash.org%2Fgraphql"
    );
  });

  it("keeps the tag tab in the path and switches it", () => {
    window.history.replaceState({}, "", "/");
    setPageNavigation({ tagId: "abc" });
    setPageNavigation({ tagEndpoint: null });
    setPageNavigation({ tagTab: null });
    switchTagTab("recent");
    expect(pageSnapshot().tagTab).toBe("recent");
    expect(window.location.pathname).toBe(
      "/plugins/stashDiscoverLite/tag/abc/recent"
    );
    expect(tagTabFromPath("/plugins/stashDiscoverLite/tag/abc/recent")).toBe(
      "recent"
    );
    expect(tagTabFromPath("/plugins/stashDiscoverLite/tag/abc")).toBeNull();
    expect(
      tagTabFromPath("/plugins/stashDiscoverLite/tag/abc/nope")
    ).toBeNull();
    switchTagTab("nope");
    expect(pageSnapshot().tagTab).toBe("recent");
  });
});

describe("the toolbars' filters", () => {
  it("stay with the view they were pressed in", () => {
    setPageNavigation({ view: "newest" });
    setPageQuery({
      criteria: [
        JSON.stringify({
          type: "released",
          modifier: "INCLUDES",
          value: ["released"],
        }),
        JSON.stringify({
          type: "scene_state",
          modifier: "INCLUDES",
          value: ["hidden"],
        }),
      ],
    });
    setPageNavigation({ sourceEndpoint: "https://b/graphql" });
    switchView("trending");
    // The criteria belong to the list they were applied to: another view opens
    // from the settings, and its address names neither parameter.
    expect(pageSnapshot().criteria).toEqual([]);
    expect(pageSnapshot().sourceEndpoint).toBeNull();
    expect(pathForView("trending")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=trending"
    );
  });

  it("stay put when the same view is selected again", () => {
    setPageNavigation({ view: "trending" });
    const criteria = [
      JSON.stringify({
        type: "released",
        modifier: "INCLUDES",
        value: ["released"],
      }),
    ];
    setPageQuery({ criteria: criteria });
    switchView("trending");
    expect(pageSnapshot().criteria).toEqual(criteria);
    setPageQuery({ criteria: [] });
  });

  it("stay with the entity tab they were pressed in", () => {
    setPageNavigation({
      performerGroup: { performer: { stashId: "abc" }, items: [] },
    });
    setPageNavigation({ performerTab: "recent" });
    setPageQuery({
      criteria: [
        JSON.stringify({
          type: "released",
          modifier: "INCLUDES",
          value: ["released"],
        }),
      ],
    });
    switchPerfTab("scenes");
    expect(pageSnapshot().performerTab).toBe("scenes");
    expect(pageSnapshot().criteria).toEqual([]);
  });
});

describe("the page in the address", () => {
  it("keeps the entity painted when its source changes", () => {
    // The same person on another source keeps the same local record; carrying
    // the group over with the new id keeps the header and the source links on
    // screen while the new source's profile and list load.
    setPageNavigation({ view: "performerFilter" });
    setPageNavigation({ performerId: "a" });
    setPageNavigation({
      performerGroup: {
        performer: { stashId: "a", localId: "local-1", name: "A" },
        items: [{ endpoint: "ep-a", scene: { id: "s1" } }],
      },
    });
    openEntitySource("performer", "b", "ep-b");
    const group = pageSnapshot().performerGroup as {
      performer: { stashId: string; localId: string; name: string };
      items: unknown[];
    };
    expect(group.performer.stashId).toBe("b");
    expect(group.performer.localId).toBe("local-1");
    expect(group.performer.name).toBe("A");
    expect(group.items).toEqual([]);
    expect(pageSnapshot().performerEndpoint).toBe("ep-b");
    expect(pageSnapshot().performerId).toBe("b");
    setPageNavigation({ performerGroup: null });
    setPageNavigation({ performerEndpoint: null });
  });

  it("keeps the list's tab, criteria, search and page on a source switch", () => {
    // The same page on another source is entered by its own address: the tab,
    // the filter, the search and the page must not be dropped on the way.
    setPageNavigation({ view: "performerFilter" });
    setPageNavigation({ performerId: "a" });
    setPageNavigation({
      performerGroup: { performer: { stashId: "a" }, items: [] },
    });
    setPageNavigation({ performerTab: "recent" });
    setPageQuery({
      criteria: [
        JSON.stringify({
          type: "tags",
          modifier: "INCLUDES_ALL",
          value: { items: [{ id: "t", label: "T" }], excluded: [] },
        }),
      ],
    });
    setPageQuery({ search: "abc" });
    setPageQuery({ page: 2 });

    openEntitySource("performer", "b", "ep-b");

    const url = new URL(window.location.href);
    expect(url.pathname).toContain("/performer/b/recent");
    expect(url.searchParams.get("endpoint")).toBe("ep-b");
    expect(url.searchParams.get("q")).toBe("abc");
    expect(url.searchParams.get("p")).toBe("2");
    expect(url.searchParams.getAll("c")).toHaveLength(1);

    setPageNavigation({ performerGroup: null });
    setPageNavigation({ performerEndpoint: null });
    setPageQuery({ criteria: [] });
    setPageQuery({ search: "" });
    setPageQuery({ page: 1 });
  });

  it("names the performers list's mode, search, sort and page", () => {
    setPageNavigation({ view: "performers" });
    setPageQuery({ performerSource: "local" });
    setPageQuery({ performerSort: "name" });
    setPageQuery({ performerSortDir: "asc" });
    setPageQuery({ search: "a" });
    setPageQuery({ page: 2 });
    setPageNavigation({ sourceEndpoint: null });
    expect(pathForView("performers")).toBe(
      "/plugins/stashDiscoverLite/performers?mode=local&q=a&sort=name&dir=asc&p=2"
    );
    // The natural order carries neither sort parameter, and the default list
    // is still named.
    setPageQuery({ performerSort: "" });
    setPageQuery({ performerSortDir: "asc" });
    setPageQuery({ performerSource: "co" });
    setPageQuery({ search: "" });
    setPageQuery({ page: 1 });
    expect(pathForView("performers")).toBe(
      "/plugins/stashDiscoverLite/performers?mode=co"
    );
  });

  it("names the performers list's filters as criteria", () => {
    setPageNavigation({ view: "performers" });
    setPageQuery({ performerSource: "hot" });
    setPageQuery({ performerSort: "" });
    setPageQuery({ performerSortDir: "asc" });
    setPageQuery({ search: "" });
    setPageQuery({ page: 1 });
    setPageNavigation({ sourceEndpoint: null });
    // The scene filters are criteria on this view; the old address
    // parameters are not written.
    setPageQuery({
      criteria: [
        JSON.stringify({
          type: "scene_state",
          modifier: "INCLUDES",
          value: ["wanted"],
        }),
      ],
    });
    expect(pathForView("performers")).toBe(
      "/plugins/stashDiscoverLite/performers?mode=hot&c=" +
        encodeURIComponent(
          JSON.stringify({
            type: "scene_state",
            modifier: "INCLUDES",
            value: ["wanted"],
          })
        )
    );
    setPageQuery({ criteria: [] });
  });

  it("names the scenes list's window and state as criteria", () => {
    setPageNavigation({ view: "subscribed" });
    setPageQuery({ page: 1 });
    setPageQuery({ sortKey: "date" });
    setPageQuery({ sortDir: "desc" });
    setPageQuery({ sortSeed: 0 });
    setPageNavigation({ sourceEndpoint: null });
    setPageQuery({
      criteria: [
        JSON.stringify({
          type: "released",
          modifier: "INCLUDES",
          value: ["released"],
        }),
        JSON.stringify({
          type: "scene_state",
          modifier: "INCLUDES",
          value: ["wanted"],
        }),
      ],
    });
    const href = pathForView("subscribed");
    expect(href).toContain("/scenes?mode=subscribed");
    expect(href).toContain("c=");
    // The old single-purpose parameters are not written.
    expect(href).not.toContain("upcoming=");
    expect(href).not.toContain("state=");
    setPageQuery({ criteria: [] });
  });

  it("keeps the page's datasets when only the entity tab changes", () => {
    // The entity header reads its source from `latest`; switching recent ↔
    // scenes must not blank it while the list refetches its own rows.
    setPageNavigation({ view: "performerFilter" });
    setPageNavigation({
      performerGroup: { performer: { stashId: "abc" }, items: [] },
    });
    setPageNavigation({ performerTab: "recent" });
    const latest = { source: { endpoint: "e" }, latest: [] };
    seedPageDatasets({ latest });
    switchPerfTab("scenes");
    expect(pageSnapshot().performerTab).toBe("scenes");
    expect(pageSnapshot().d.latest).toBe(latest);
    seedPageDatasets({});
    setPageNavigation({ performerGroup: null });
  });

  it("names the list's page for the views that read one window", () => {
    setPageNavigation({ view: "newest" });
    setPageQuery({ page: 3 });
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest&p=3"
    );
    setPageQuery({ page: 1 });
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest"
    );
  });

  it("names the list's sort, and leaves the default out", () => {
    setPageNavigation({ view: "newest" });
    setPageQuery({ sortKey: "marked" });
    setPageQuery({ sortDir: "asc" });
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest&sort=marked&dir=asc"
    );
    // The view's own order needs no parameters, and a key it cannot offer
    // (the ranking's) is not written at all.
    setPageQuery({ sortKey: "date" });
    setPageQuery({ sortDir: "desc" });
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest"
    );
    setPageQuery({ sortKey: "hot" });
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest"
    );
    setPageQuery({ sortKey: "random" });
    setPageQuery({ sortDir: "desc" });
    setPageQuery({ sortSeed: 42 });
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest&sort=random&dir=desc&seed=42"
    );
    setPageQuery({ sortKey: "date" });
    setPageQuery({ sortSeed: 0 });
  });

  it("names the list's search, and drops it when empty", () => {
    setPageNavigation({ view: "newest" });
    setPageQuery({ sortKey: "date" });
    setPageQuery({ sortDir: "desc" });
    setPageQuery({ search: "alpha" });
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest&q=alpha"
    );
    setPageQuery({ search: "" });
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest"
    );
  });

  it("names the search mode's field only when it is not the default", () => {
    setPageNavigation({ view: "search" });
    setPageQuery({ search: "SSIS-123" });
    setPageQuery({ searchBy: "title" });
    expect(pathForView("search")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=search&q=SSIS-123&by=title"
    );
    setPageQuery({ searchBy: "code" });
    expect(pathForView("search")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=search&q=SSIS-123"
    );
    setPageQuery({ search: "" });
    setPageNavigation({ view: "newest" });
  });

  it("switches the search field and re-runs the current term", () => {
    setPageNavigation({ view: "search" });
    setPageQuery({ search: "" });
    setPageQuery({ searchBy: "code" });
    setPageQuery({ page: 2 });
    setPageQuery({ searchRun: 0 });
    window.history.replaceState(
      {},
      "",
      "/plugins/stashDiscoverLite/scenes?mode=search"
    );

    setSearchBy("title");

    expect(pageSnapshot().searchBy).toBe("title");
    expect(pageSnapshot().page).toBe(1);
    expect(pageSnapshot().searchRun).toBe(0);
    expect(new URL(window.location.href).searchParams.get("by")).toBe("title");
    setPageQuery({ searchBy: "code" });
    setPageQuery({ page: 1 });
  });

  it("names the list's source for the windowed views", () => {
    setPageNavigation({ view: "newest" });
    setPageQuery({ page: 1 });
    setPageNavigation({ sourceEndpoint: "https://b/graphql" });
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest&endpoint=https%3A%2F%2Fb%2Fgraphql"
    );
    setPageNavigation({ sourceEndpoint: null });
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest"
    );
  });

  it("starts another source at page one and writes that page", () => {
    setPageNavigation({ view: "newest" });
    setPageQuery({ page: 3 });
    setPageNavigation({ sourceEndpoint: null });

    setSourceEndpoint("https://b/graphql");

    expect(pageSnapshot().page).toBe(1);
    const url = new URL(window.location.href);
    expect(url.searchParams.get("endpoint")).toBe("https://b/graphql");
    expect(url.searchParams.get("p")).toBeNull();
  });

  it("names the page of an entity page's list too", () => {
    // The entity pages slice locally, but the page is still the address's:
    // one `p` for every list, so a rewrite from elsewhere cannot drop it.
    setPageQuery({ page: 3 });
    setPageNavigation({
      performerGroup: { performer: { stashId: "abc" }, items: [] },
    });
    setPageNavigation({ performerEndpoint: null });
    setPageNavigation({ performerTab: null });
    expect(pathForView("performerFilter")).toBe(
      "/plugins/stashDiscoverLite/performer/abc?p=3"
    );
    setPageQuery({ page: 1 });
    expect(pathForView("performerFilter")).toBe(
      "/plugins/stashDiscoverLite/performer/abc"
    );
  });

  it("starts a tab's list on page one", () => {
    setPageQuery({ page: 4 });
    setPageNavigation({
      performerGroup: { performer: { stashId: "abc" }, items: [] },
    });
    setPageNavigation({ performerTab: "recent" });
    switchPerfTab("scenes");
    // Another tab is another list; its pages are not the previous one's.
    expect(pageSnapshot().page).toBe(1);
  });

  it("returns a page whose entity does not exist to the overview", () => {
    const toast = vi.fn();
    setPageActions({
      switchView: vi.fn(),
      ensureData: vi.fn(),
      openPerformerFilter: vi.fn(),
      openPerformer: vi.fn(),
      toast,
      callGQL: vi.fn(),
    });
    setPageNavigation({ view: "studioFilter" });
    setPageNavigation({ studioId: "gone" });
    setPageNavigation({ studioTab: "recent" });
    setPageNavigation({ studioEndpoint: "https://box.test/graphql" });
    setPageQuery({ criteria: ["c=x"] });
    setPageQuery({ page: 2 });

    entityNotFound("studio");

    expect(pageSnapshot().view).toBe("overview");
    expect(pageSnapshot().studioId).toBeNull();
    expect(pageSnapshot().studioTab).toBeNull();
    expect(pageSnapshot().studioEndpoint).toBeNull();
    expect(pageSnapshot().page).toBe(1);
    // The missing entity's filter belonged to the page that is gone.
    expect(pageSnapshot().criteria).toEqual([]);
    expect(toast).toHaveBeenCalled();
  });
});

describe("the filters and the datasets", () => {
  it("keep an entity page's datasets, so its header stays painted", () => {
    setPageNavigation({ view: "performerFilter" });
    setPageQuery({ criteria: [] });
    seedPageDatasets({ latest: { source: { endpoint: "https://e/graphql" } } });

    setIncludeUpcoming(false);

    // The works reader keys on the criteria; the header's `latest` does not.
    // Clearing it would blank the whole page for a round trip.
    expect(pageSnapshot().criteria.join("|")).toContain("released");
    expect(pageSnapshot().d.latest).toBeDefined();
    setPageQuery({ criteria: [] });
  });

  it("drop the scene-feed views' rows, which were read with the old filter", () => {
    setPageNavigation({ view: "newest" });
    setPageQuery({ criteria: [] });
    seedPageDatasets({ newest: { items: [] } });

    setIncludeUpcoming(false);

    expect(pageSnapshot().d.newest).toBeUndefined();
    setPageQuery({ criteria: [] });
  });
});

describe("clearing every criterion", () => {
  it("writes the cleared marker instead of the saved defaults", () => {
    // Removing the last chip is the reader clearing the list, not a reset to
    // the settings: the bare `c=` marker keeps that through a reload, and
    // the model decodes it to no criterion, so the chip does not come back.
    setPageNavigation({ view: "newest" });
    setPageQuery({ criteria: [] });

    applySceneFilter(filterFromPage({ criteria: [] }));

    expect(pageSnapshot().criteria).toEqual([""]);
    // The address keeps the marker, so a reload stays cleared instead of
    // seeding the settings back.
    expect(pathForView("newest")).toContain("c=");
    expect(
      filterFromPage({ criteria: pageSnapshot().criteria }).criteria
    ).toHaveLength(0);
    setPageQuery({ criteria: [] });
  });

  it("keeps the performers list cleared through a reload too", () => {
    setPageNavigation({ view: "performers" });
    setPageQuery({ criteria: [] });

    setPerformerFilter({ criteria: [] });

    // The same bare marker the scene lists write: a reload opens the list
    // cleared instead of seeding the saved performer filter back.
    expect(pageSnapshot().criteria).toEqual([""]);
    expect(pathForView("performers")).toContain("c=");
    setPageQuery({ criteria: [] });
  });
});

describe("a view opened with its navigation", () => {
  it("applies the extra navigation in the same switch", () => {
    setPageNavigation({ view: "overview" });
    switchView("performerFilter", {
      performerGroup: { performer: { stashId: "p1" }, items: [] },
      performerTab: "recent",
    });
    expect(pageSnapshot().view).toBe("performerFilter");
    expect(pageSnapshot().performerGroup).toMatchObject({
      performer: { stashId: "p1" },
    });
    expect(pageSnapshot().performerTab).toBe("recent");
  });

  it("switches an entity tab in one store update", () => {
    setPageNavigation({
      view: "performerFilter",
      performerGroup: { performer: { stashId: "p1" }, items: [] },
      performerTab: "scenes",
    });
    setPageQuery({ criteria: ["one"] });
    let updates = 0;
    const stop = usePageStore.subscribe(() => {
      updates += 1;
    });
    switchPerfTab("recent");
    stop();
    expect(updates).toBe(1);
    expect(pageSnapshot().performerTab).toBe("recent");
    expect(pageSnapshot().criteria).toEqual([]);
  });
});
