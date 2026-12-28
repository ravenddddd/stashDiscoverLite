// @vitest-environment jsdom
/**
 * Reading an address and applying it.
 *
 * The page follows one implementation from two entry points — the host
 * router's location and the window poll — and it used to parse each itself.
 * These tests keep the record and the change flags honest; the window cases
 * below drive the whole fallback path.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { applyAddress, parseAddress } from "@/features/discover/address";
import { syncViewFromLocation } from "@/features/discover/page";
import { viewDataKeys } from "@/features/discover/page-data";
import { pageState } from "@/features/core/state";

beforeEach(() => {
  pageState.view = "subscribed";
  pageState.scenesMode = "subscribed";
  pageState.page = 1;
  pageState.sourceEndpoint = null;
  pageState.criteria = [];
  pageState.sortKey = "date";
  pageState.sortDir = "desc";
  pageState.sortSeed = 0;
  pageState.search = "";
  pageState.searchBy = "code";
  pageState.searchRun = 0;
  pageState.d = {};
  pageState.performerId = null;
  pageState.performerTab = null;
  pageState.performerEndpoint = null;
  pageState.performerGroup = null;
  pageState.performerSource = "co";
  pageState.performerSort = "";
  pageState.performerSortDir = "asc";
  pageState.performerSeed = null;
});

describe("parseAddress", () => {
  it("reads the scene list's page layers", () => {
    const address = parseAddress(
      "/plugins/stashDiscoverLite/scenes",
      "?mode=newest&endpoint=https%3A%2F%2Fbox.test%2Fgraphql&q=abc&sort=duration&dir=asc&p=2&c=one&c=two"
    );

    expect(address.view).toBe("newest");
    expect(address.mode).toBe("newest");
    expect(address.page).toBe(2);
    expect(address.source).toBe("https://box.test/graphql");
    expect(address.sort).toEqual({ key: "duration", dir: "asc", seed: 0 });
    expect(address.query).toBe("abc");
    expect(address.criteria).toEqual(["one", "two"]);
  });

  it("reads an entity page's id, tab and source", () => {
    const address = parseAddress(
      "/plugins/stashDiscoverLite/performer/abc/recent",
      "?endpoint=https%3A%2F%2Fbox.test%2Fgraphql&p=3"
    );

    expect(address.view).toBe("performerFilter");
    expect(address.mode).toBeNull();
    expect(address.page).toBe(3);
    expect(address.performer).toEqual({
      id: "abc",
      tab: "recent",
      endpoint: "https://box.test/graphql",
    });
    expect(address.studio).toEqual({
      id: null,
      tab: null,
      endpoint: "https://box.test/graphql",
    });
  });

  it("opens the hot tab on the ranking's own order", () => {
    const address = parseAddress(
      "/plugins/stashDiscoverLite/performer/abc/hot",
      "?endpoint=https%3A%2F%2Fbox.test%2Fgraphql"
    );
    expect(address.sort).toEqual({ key: "hot", dir: "desc", seed: 0 });
  });

  it("reads the performers list's own mode, sort and seed", () => {
    const named = parseAddress(
      "/plugins/stashDiscoverLite/performers",
      "?mode=local&sort=name&dir=asc"
    );
    expect(named.performers).toEqual({
      source: "local",
      sort: "name",
      dir: "asc",
      seed: null,
    });

    // The seed only outlives the page turn for the shuffle.
    const shuffled = parseAddress(
      "/plugins/stashDiscoverLite/performers",
      "?mode=co&sort=random&seed=42"
    );
    expect(shuffled.performers?.seed).toBe(42);
  });

  it("reads and writes the search mode's field", () => {
    const titled = parseAddress(
      "/plugins/stashDiscoverLite/scenes",
      "?mode=search&q=hello&by=title"
    );
    expect(titled.searchBy).toBe("title");
    const plain = parseAddress(
      "/plugins/stashDiscoverLite/scenes",
      "?mode=search&q=hello"
    );
    expect(plain.searchBy).toBe("code");
  });

  it("names no performer layers on another view", () => {
    const address = parseAddress("/plugins/stashDiscoverLite/scenes", "");
    expect(address.performers).toBeNull();
  });
});

describe("applyAddress", () => {
  it("writes the address into the page and reports every change", () => {
    const changes = applyAddress(
      parseAddress(
        "/plugins/stashDiscoverLite/scenes",
        "?mode=trending&endpoint=https%3A%2F%2Fbox.test%2Fgraphql&q=abc&sort=duration&dir=asc&p=2&c=one"
      )
    );

    expect(pageState.sourceEndpoint).toBe("https://box.test/graphql");
    expect(pageState.sortKey).toBe("duration");
    expect(pageState.sortDir).toBe("asc");
    expect(pageState.search).toBe("abc");
    expect(pageState.criteria).toEqual(["one"]);
    expect(pageState.page).toBe(2);
    expect(changes).toMatchObject({
      viewChanged: true,
      pageChanged: true,
      sourceChanged: true,
      sortChanged: true,
      searchChanged: true,
      criteriaChanged: true,
    });
  });

  it("keeps the downloads page's filters out of the list state", () => {
    pageState.view = "newest";
    pageState.search = "kept";
    pageState.sortKey = "date";
    pageState.sortDir = "desc";

    const changes = applyAddress(
      parseAddress(
        "/plugins/stashDiscoverLite/downloads",
        "?q=ledger&sort=title&dir=asc&page=3&per=20&status=error&downloader=whisparr"
      )
    );

    expect(pageState.search).toBe("kept");
    expect(pageState.sortKey).toBe("date");
    expect(pageState.sortDir).toBe("desc");
    expect(pageState.page).toBe(1);
    expect(changes).toMatchObject({
      viewChanged: true,
      pageChanged: false,
      sortChanged: false,
      searchChanged: false,
    });
  });

  it("reports no change for the address already applied", () => {
    pageState.view = "newest";
    pageState.page = 1;
    pageState.sortKey = "date";
    pageState.sortDir = "desc";
    const address = parseAddress(
      "/plugins/stashDiscoverLite/scenes",
      "?mode=newest"
    );

    const changes = applyAddress(address);

    expect(changes).toMatchObject({
      viewChanged: false,
      pageChanged: false,
      sourceChanged: false,
      sortChanged: false,
      searchChanged: false,
      criteriaChanged: false,
      performerChanged: false,
      tabChanged: false,
      samePerformer: true,
      sameStudio: true,
      sameTag: true,
    });
  });

  it("treats the group's performer as the one on screen", () => {
    // A card opens its performer before the address names the same id; the
    // header must not be cleared on the way.
    pageState.view = "performerFilter";
    pageState.performerId = "a";
    pageState.performerGroup = { performer: { stashId: "b" }, items: [] };

    const changes = applyAddress(
      parseAddress("/plugins/stashDiscoverLite/performer/b", "")
    );

    expect(changes.samePerformer).toBe(true);
    expect(changes.resetPerformerGroup).toBe(false);
  });

  it("clears the group when the address names another performer", () => {
    pageState.view = "performerFilter";
    pageState.performerId = "a";
    pageState.performerGroup = { performer: { stashId: "a" }, items: [] };

    const changes = applyAddress(
      parseAddress("/plugins/stashDiscoverLite/performer/b", "")
    );

    expect(changes.samePerformer).toBe(false);
    expect(changes.resetPerformerGroup).toBe(true);
  });

  it("reads the performers list's seed as a change", () => {
    pageState.view = "performers";
    pageState.performerSort = "random";
    pageState.performerSeed = 7;

    const changes = applyAddress(
      parseAddress(
        "/plugins/stashDiscoverLite/performers",
        "?mode=co&sort=random&seed=42"
      )
    );

    expect(pageState.performerSeed).toBe(42);
    expect(changes.performerChanged).toBe(true);
  });

  it("counts a term on the search view as a run", () => {
    const changes = applyAddress(
      parseAddress("/plugins/stashDiscoverLite/scenes", "?mode=search&q=abc")
    );

    expect(changes.searchChanged).toBe(true);
    expect(pageState.searchRun).toBe(1);
  });

  it("changes the search field without forcing a source run", () => {
    pageState.view = "search";
    pageState.search = "abc";
    pageState.searchBy = "code";
    pageState.searchRun = 0;
    const changes = applyAddress(
      parseAddress(
        "/plugins/stashDiscoverLite/scenes",
        "?mode=search&q=abc&by=title"
      )
    );

    expect(changes.searchByChanged).toBe(true);
    expect(pageState.searchBy).toBe("title");
    expect(pageState.searchRun).toBe(0);
  });
});

describe("following the window's address", () => {
  it("re-applies a tab switch without reading the subscription feed", () => {
    // The performer page reads its own row and profile now, so its address
    // changes must not re-read the feed for a header it no longer uses.
    pageState.view = "performerFilter";
    pageState.performerId = "performer-tab-datasets";
    pageState.performerTab = "scenes";
    pageState.performerEndpoint = "https://stashdb.org/graphql";
    pageState.d = {};
    window.history.replaceState(
      {},
      "",
      "/plugins/stashDiscoverLite/performer/performer-tab-datasets/scenes?endpoint=https%3A%2F%2Fstashdb.org%2Fgraphql"
    );
    syncViewFromLocation();

    window.history.replaceState(
      {},
      "",
      "/plugins/stashDiscoverLite/performer/performer-tab-datasets/recent?endpoint=https%3A%2F%2Fstashdb.org%2Fgraphql"
    );
    syncViewFromLocation();

    expect(window.location.pathname).toContain(
      "/performer/performer-tab-datasets/recent"
    );
    expect(viewDataKeys("performerFilter")).toEqual([]);
    expect(pageState.sourceEndpoint).toBe("https://stashdb.org/graphql");
  });

  it("clears a painted group when the address names another performer", () => {
    pageState.view = "performerFilter";
    pageState.performerId = "performer-a";
    pageState.performerGroup = {
      performer: { stashId: "performer-a" },
      items: [],
    };
    window.history.replaceState(
      {},
      "",
      "/plugins/stashDiscoverLite/performer/performer-b"
    );

    syncViewFromLocation();

    expect(pageState.performerId).toBe("performer-b");
    expect(pageState.performerGroup).toBeNull();
    expect(pageState.view).toBe("performerFilter");
  });

  it("opens an entity page from another view", () => {
    pageState.view = "overview";
    window.history.replaceState(
      {},
      "",
      "/plugins/stashDiscoverLite/studio/studio-a"
    );

    syncViewFromLocation();

    expect(pageState.view).toBe("studioFilter");
    expect(pageState.studioId).toBe("studio-a");
  });

  it("does not read the feed to open an entity page", () => {
    // Every entity page resolves its own source; none of them reads the
    // subscription feed just to learn which source that is.
    expect(viewDataKeys("performerFilter")).toEqual([]);
    expect(viewDataKeys("studioFilter")).toEqual([]);
    expect(viewDataKeys("tagFilter")).toEqual([]);
  });

  it("rewrites an entity address without an id to the page's root", () => {
    // A real Stash page carries `<base href="/">`; without it jsdom resolves
    // `appUrl` against the current, nested location.
    const base = document.createElement("base");
    base.href = "/";
    document.head.appendChild(base);
    try {
      pageState.view = "overview";
      pageState.studioId = null;
      window.history.replaceState(
        {},
        "",
        "/plugins/stashDiscoverLite/performer"
      );

      syncViewFromLocation();

      expect(pageState.view).toBe("overview");
      expect(window.location.pathname).toBe("/plugins/stashDiscoverLite");
    } finally {
      base.remove();
    }
  });
});
