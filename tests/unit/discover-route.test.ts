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
import { pageState } from "@/features/core/state";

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
    pageState.view = "trending";
    pageState.scenesMode = "trending";
    switchView("scenes");
    expect(pageState.view).toBe("trending");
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
    pageState.performerGroup = { performer: { stashId: "abc" }, items: [] };
    pageState.performerEndpoint = null;
    expect(pathForView("performerFilter")).toBe(
      "/plugins/stashDiscoverLite/performer/abc"
    );
    pageState.performerEndpoint = "https://javstash.org/graphql";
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
    pageState.scenesMode = "";
    expect(viewHref("scenes")).toContain("mode=cached");
  });

  it("carries the cached list's page and source", () => {
    // The cached list reads a window from the store like the source lists, so
    // its page rides in the address; its read is still one source's rows, so
    // the address names that source too.
    pageState.view = "cached";
    pageState.page = 2;
    pageState.sourceEndpoint = "https://stashdb.org/graphql";
    const url = pathForView("cached");
    expect(url).toContain("mode=cached");
    expect(url).toContain("p=2");
    expect(url).toContain("endpoint=");
    pageState.page = 1;
  });

  it("keeps the performer tab in the path, as Stash's own page does", () => {
    pageState.performerGroup = { performer: { stashId: "abc" }, items: [] };
    pageState.performerEndpoint = null;
    pageState.performerTab = "recent";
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
    pageState.performerTab = "discover";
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
    pageState.performerGroup = { performer: { stashId: "abc" }, items: [] };
    pageState.performerEndpoint = null;
    pageState.performerTab = null;
    switchPerfTab("scenes");
    expect(pageState.performerTab).toBe("scenes");
    expect(window.location.pathname).toBe(
      "/plugins/stashDiscoverLite/performer/abc/scenes"
    );
    // An unknown key is not a tab.
    switchPerfTab("nope");
    expect(pageState.performerTab).toBe("scenes");
  });

  it("sorts the hot tab by the ranking and restores the previous sort", () => {
    pageState.performerGroup = { performer: { stashId: "abc" }, items: [] };
    pageState.performerEndpoint = null;
    pageState.performerTab = null;
    pageState.sortKey = "title";
    pageState.sortDir = "asc";
    switchPerfTab("hot");
    expect(pageState.sortKey).toBe("hot");
    expect(pageState.sortDir).toBe("desc");
    switchPerfTab("scenes");
    expect(pageState.sortKey).toBe("title");
    expect(pageState.sortDir).toBe("asc");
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
    pageState.studioId = "abc";
    pageState.studioEndpoint = null;
    pageState.studioTab = null;
    expect(pathForView("studioFilter")).toBe(
      "/plugins/stashDiscoverLite/studio/abc"
    );
    pageState.studioEndpoint = "https://javstash.org/graphql";
    expect(pathForView("studioFilter")).toBe(
      "/plugins/stashDiscoverLite/studio/abc?endpoint=https%3A%2F%2Fjavstash.org%2Fgraphql"
    );
  });

  it("keeps the studio tab in the path and switches it", () => {
    window.history.replaceState({}, "", "/");
    pageState.studioId = "abc";
    pageState.studioEndpoint = null;
    pageState.studioTab = null;
    switchStudioTab("recent");
    expect(pageState.studioTab).toBe("recent");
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
    expect(pageState.studioTab).toBe("recent");
  });

  it("routes one tag to a page of its own", () => {
    window.history.replaceState({}, "", "/");
    expect(viewFromPath("/plugins/stashDiscoverLite/tag/abc")).toBe(
      "tagFilter"
    );
    expect(tagIdFromPath("/plugins/stashDiscoverLite/tag/abc")).toBe("abc");
    expect(tagIdFromPath("/plugins/stashDiscoverLite/tags")).toBeNull();
    pageState.tagId = "abc";
    pageState.tagEndpoint = null;
    pageState.tagTab = null;
    expect(pathForView("tagFilter")).toBe("/plugins/stashDiscoverLite/tag/abc");
    pageState.tagEndpoint = "https://javstash.org/graphql";
    expect(pathForView("tagFilter")).toBe(
      "/plugins/stashDiscoverLite/tag/abc?endpoint=https%3A%2F%2Fjavstash.org%2Fgraphql"
    );
  });

  it("keeps the tag tab in the path and switches it", () => {
    window.history.replaceState({}, "", "/");
    pageState.tagId = "abc";
    pageState.tagEndpoint = null;
    pageState.tagTab = null;
    switchTagTab("recent");
    expect(pageState.tagTab).toBe("recent");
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
    expect(pageState.tagTab).toBe("recent");
  });
});

describe("the toolbars' filters", () => {
  it("stay with the view they were pressed in", () => {
    pageState.view = "newest";
    pageState.criteria = [
      JSON.stringify({
        type: "released",
        modifier: "INCLUDES",
        value: ["released"],
      }),
      JSON.stringify({
        type: "scene_state",
        modifier: "INCLUDES",
        value: ["ignored"],
      }),
    ];
    pageState.sourceEndpoint = "https://b/graphql";
    switchView("trending");
    // The criteria belong to the list they were applied to: another view opens
    // from the settings, and its address names neither parameter.
    expect(pageState.criteria).toEqual([]);
    expect(pageState.sourceEndpoint).toBeNull();
    expect(pathForView("trending")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=trending"
    );
  });

  it("stay put when the same view is selected again", () => {
    pageState.view = "trending";
    const criteria = [
      JSON.stringify({
        type: "released",
        modifier: "INCLUDES",
        value: ["released"],
      }),
    ];
    pageState.criteria = criteria;
    switchView("trending");
    expect(pageState.criteria).toEqual(criteria);
    pageState.criteria = [];
  });

  it("stay with the entity tab they were pressed in", () => {
    pageState.performerGroup = { performer: { stashId: "abc" }, items: [] };
    pageState.performerTab = "recent";
    pageState.criteria = [
      JSON.stringify({
        type: "released",
        modifier: "INCLUDES",
        value: ["released"],
      }),
    ];
    switchPerfTab("scenes");
    expect(pageState.performerTab).toBe("scenes");
    expect(pageState.criteria).toEqual([]);
  });
});

describe("the page in the address", () => {
  it("keeps the entity painted when its source changes", () => {
    // The same person on another source keeps the same local record; carrying
    // the group over with the new id keeps the header and the source links on
    // screen while the new source's profile and list load.
    pageState.view = "performerFilter";
    pageState.performerId = "a";
    pageState.performerGroup = {
      performer: { stashId: "a", localId: "local-1", name: "A" },
      items: [{ endpoint: "ep-a", scene: { id: "s1" } }],
    };
    openEntitySource("performer", "b", "ep-b");
    const group = pageState.performerGroup as {
      performer: { stashId: string; localId: string; name: string };
      items: unknown[];
    };
    expect(group.performer.stashId).toBe("b");
    expect(group.performer.localId).toBe("local-1");
    expect(group.performer.name).toBe("A");
    expect(group.items).toEqual([]);
    expect(pageState.performerEndpoint).toBe("ep-b");
    expect(pageState.performerId).toBe("b");
    pageState.performerGroup = null;
    pageState.performerEndpoint = null;
  });

  it("keeps the list's tab, criteria, search and page on a source switch", () => {
    // The same page on another source is entered by its own address: the tab,
    // the filter, the search and the page must not be dropped on the way.
    pageState.view = "performerFilter";
    pageState.performerId = "a";
    pageState.performerGroup = { performer: { stashId: "a" }, items: [] };
    pageState.performerTab = "recent";
    pageState.criteria = [
      JSON.stringify({
        type: "tags",
        modifier: "INCLUDES_ALL",
        value: { items: [{ id: "t", label: "T" }], excluded: [] },
      }),
    ];
    pageState.search = "abc";
    pageState.page = 2;

    openEntitySource("performer", "b", "ep-b");

    const url = new URL(window.location.href);
    expect(url.pathname).toContain("/performer/b/recent");
    expect(url.searchParams.get("endpoint")).toBe("ep-b");
    expect(url.searchParams.get("q")).toBe("abc");
    expect(url.searchParams.get("p")).toBe("2");
    expect(url.searchParams.getAll("c")).toHaveLength(1);

    pageState.performerGroup = null;
    pageState.performerEndpoint = null;
    pageState.criteria = [];
    pageState.search = "";
    pageState.page = 1;
  });

  it("names the performers list's mode, search, sort and page", () => {
    pageState.view = "performers";
    pageState.performerSource = "local";
    pageState.performerSort = "name";
    pageState.performerSortDir = "asc";
    pageState.search = "a";
    pageState.page = 2;
    pageState.sourceEndpoint = null;
    expect(pathForView("performers")).toBe(
      "/plugins/stashDiscoverLite/performers?mode=local&q=a&sort=name&dir=asc&p=2"
    );
    // The natural order carries neither sort parameter, and the default list
    // is still named.
    pageState.performerSort = "";
    pageState.performerSortDir = "asc";
    pageState.performerSource = "co";
    pageState.search = "";
    pageState.page = 1;
    expect(pathForView("performers")).toBe(
      "/plugins/stashDiscoverLite/performers?mode=co"
    );
  });

  it("names the performers list's filters as criteria", () => {
    pageState.view = "performers";
    pageState.performerSource = "hot";
    pageState.performerSort = "";
    pageState.performerSortDir = "asc";
    pageState.search = "";
    pageState.page = 1;
    pageState.sourceEndpoint = null;
    // The scene filters are criteria on this view; the old address
    // parameters are not written.
    pageState.criteria = [
      JSON.stringify({
        type: "scene_state",
        modifier: "INCLUDES",
        value: ["wanted"],
      }),
    ];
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
    pageState.criteria = [];
  });

  it("names the scenes list's window and state as criteria", () => {
    pageState.view = "subscribed";
    pageState.page = 1;
    pageState.sortKey = "date";
    pageState.sortDir = "desc";
    pageState.sortSeed = 0;
    pageState.sourceEndpoint = null;
    pageState.criteria = [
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
    ];
    const href = pathForView("subscribed");
    expect(href).toContain("/scenes?mode=subscribed");
    expect(href).toContain("c=");
    // The old single-purpose parameters are not written.
    expect(href).not.toContain("upcoming=");
    expect(href).not.toContain("state=");
    pageState.criteria = [];
  });

  it("keeps the page's datasets when only the entity tab changes", () => {
    // The entity header reads its source from `latest`; switching recent ↔
    // scenes must not blank it while the list refetches its own rows.
    pageState.view = "performerFilter";
    pageState.performerGroup = { performer: { stashId: "abc" }, items: [] };
    pageState.performerTab = "recent";
    const latest = { source: { endpoint: "e" }, latest: [] };
    pageState.d = { latest };
    switchPerfTab("scenes");
    expect(pageState.performerTab).toBe("scenes");
    expect(pageState.d.latest).toBe(latest);
    pageState.d = {};
    pageState.performerGroup = null;
  });

  it("names the list's page for the views that read one window", () => {
    pageState.view = "newest";
    pageState.page = 3;
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest&p=3"
    );
    pageState.page = 1;
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest"
    );
  });

  it("names the list's sort, and leaves the default out", () => {
    pageState.view = "newest";
    pageState.sortKey = "marked";
    pageState.sortDir = "asc";
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest&sort=marked&dir=asc"
    );
    // The view's own order needs no parameters, and a key it cannot offer
    // (the ranking's) is not written at all.
    pageState.sortKey = "date";
    pageState.sortDir = "desc";
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest"
    );
    pageState.sortKey = "hot";
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest"
    );
    pageState.sortKey = "random";
    pageState.sortDir = "desc";
    pageState.sortSeed = 42;
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest&sort=random&dir=desc&seed=42"
    );
    pageState.sortKey = "date";
    pageState.sortSeed = 0;
  });

  it("names the list's search, and drops it when empty", () => {
    pageState.view = "newest";
    pageState.sortKey = "date";
    pageState.sortDir = "desc";
    pageState.search = "alpha";
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest&q=alpha"
    );
    pageState.search = "";
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest"
    );
  });

  it("names the search mode's field only when it is not the default", () => {
    pageState.view = "search";
    pageState.search = "SSIS-123";
    pageState.searchBy = "title";
    expect(pathForView("search")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=search&q=SSIS-123&by=title"
    );
    pageState.searchBy = "code";
    expect(pathForView("search")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=search&q=SSIS-123"
    );
    pageState.search = "";
    pageState.view = "newest";
  });

  it("switches the search field and re-runs the current term", () => {
    pageState.view = "search";
    pageState.search = "";
    pageState.searchBy = "code";
    pageState.page = 2;
    pageState.searchRun = 0;
    window.history.replaceState(
      {},
      "",
      "/plugins/stashDiscoverLite/scenes?mode=search"
    );

    setSearchBy("title");

    expect(pageState.searchBy).toBe("title");
    expect(pageState.page).toBe(1);
    expect(pageState.searchRun).toBe(0);
    expect(new URL(window.location.href).searchParams.get("by")).toBe("title");
    pageState.searchBy = "code";
    pageState.page = 1;
  });

  it("names the list's source for the windowed views", () => {
    pageState.view = "newest";
    pageState.page = 1;
    pageState.sourceEndpoint = "https://b/graphql";
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest&endpoint=https%3A%2F%2Fb%2Fgraphql"
    );
    pageState.sourceEndpoint = null;
    expect(pathForView("newest")).toBe(
      "/plugins/stashDiscoverLite/scenes?mode=newest"
    );
  });

  it("starts another source at page one and writes that page", () => {
    pageState.view = "newest";
    pageState.page = 3;
    pageState.sourceEndpoint = null;

    setSourceEndpoint("https://b/graphql");

    expect(pageState.page).toBe(1);
    const url = new URL(window.location.href);
    expect(url.searchParams.get("endpoint")).toBe("https://b/graphql");
    expect(url.searchParams.get("p")).toBeNull();
  });

  it("names the page of an entity page's list too", () => {
    // The entity pages slice locally, but the page is still the address's:
    // one `p` for every list, so a rewrite from elsewhere cannot drop it.
    pageState.page = 3;
    pageState.performerGroup = { performer: { stashId: "abc" }, items: [] };
    pageState.performerEndpoint = null;
    pageState.performerTab = null;
    expect(pathForView("performerFilter")).toBe(
      "/plugins/stashDiscoverLite/performer/abc?p=3"
    );
    pageState.page = 1;
    expect(pathForView("performerFilter")).toBe(
      "/plugins/stashDiscoverLite/performer/abc"
    );
  });

  it("starts a tab's list on page one", () => {
    pageState.page = 4;
    pageState.performerGroup = { performer: { stashId: "abc" }, items: [] };
    pageState.performerTab = "recent";
    switchPerfTab("scenes");
    // Another tab is another list; its pages are not the previous one's.
    expect(pageState.page).toBe(1);
  });

  it("returns a page whose entity does not exist to the overview", () => {
    const toast = vi.fn();
    setPageActions({
      render: vi.fn(),
      switchView: vi.fn(),
      ensureData: vi.fn(),
      openPerformerFilter: vi.fn(),
      openPerformer: vi.fn(),
      toast,
      callGQL: vi.fn(),
    });
    pageState.view = "studioFilter";
    pageState.studioId = "gone";
    pageState.studioTab = "recent";
    pageState.studioEndpoint = "https://box.test/graphql";
    pageState.criteria = ["c=x"];
    pageState.page = 2;

    entityNotFound("studio");

    expect(pageState.view).toBe("overview");
    expect(pageState.studioId).toBeNull();
    expect(pageState.studioTab).toBeNull();
    expect(pageState.studioEndpoint).toBeNull();
    expect(pageState.page).toBe(1);
    // The missing entity's filter belonged to the page that is gone.
    expect(pageState.criteria).toEqual([]);
    expect(toast).toHaveBeenCalled();
  });
});

describe("the filters and the datasets", () => {
  it("keep an entity page's datasets, so its header stays painted", () => {
    pageState.view = "performerFilter";
    pageState.criteria = [];
    pageState.d = { latest: { source: { endpoint: "https://e/graphql" } } };

    setIncludeUpcoming(false);

    // The works reader keys on the criteria; the header's `latest` does not.
    // Clearing it would blank the whole page for a round trip.
    expect(pageState.criteria.join("|")).toContain("released");
    expect(pageState.d.latest).toBeDefined();
    pageState.criteria = [];
  });

  it("drop the scene-feed views' rows, which were read with the old filter", () => {
    pageState.view = "newest";
    pageState.criteria = [];
    pageState.d = { newest: { items: [] } };

    setIncludeUpcoming(false);

    expect(pageState.d.newest).toBeUndefined();
    pageState.criteria = [];
  });
});

describe("clearing every criterion", () => {
  it("writes the cleared marker instead of the saved defaults", () => {
    // Removing the last chip is the reader clearing the list, not a reset to
    // the settings: the bare `c=` marker keeps that through a reload, and
    // the model decodes it to no criterion, so the chip does not come back.
    pageState.view = "newest";
    pageState.criteria = [];

    applySceneFilter(filterFromPage({ criteria: [] }));

    expect(pageState.criteria).toEqual([""]);
    // The address keeps the marker, so a reload stays cleared instead of
    // seeding the settings back.
    expect(pathForView("newest")).toContain("c=");
    expect(
      filterFromPage({ criteria: pageState.criteria }).criteria
    ).toHaveLength(0);
    pageState.criteria = [];
  });

  it("keeps the performers list cleared through a reload too", () => {
    pageState.view = "performers";
    pageState.criteria = [];

    setPerformerFilter({ criteria: [] });

    // The same bare marker the scene lists write: a reload opens the list
    // cleared instead of seeding the saved performer filter back.
    expect(pageState.criteria).toEqual([""]);
    expect(pathForView("performers")).toContain("c=");
    pageState.criteria = [];
  });
});
