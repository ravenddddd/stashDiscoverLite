// @vitest-environment jsdom
/**
 * The page-layer filters an address names. One implementation feeds both the
 * router effect and the polling fallback; the router path used to ignore
 * `cached` and the list source, so Back landed on an address whose scope the
 * list did not use.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  applyAddressFilters,
  switchPerfTab,
  syncViewFromLocation,
} from "@/features/discover/page";
import { viewDataKeys } from "@/features/discover/page-data";
import { pageState } from "@/features/discover/state";

beforeEach(() => {
  pageState.view = "subscribed";
  pageState.cacheOnly = null;
  pageState.sourceEndpoint = null;
  pageState.includeUpcoming = null;
  pageState.sceneState = "normal";
  pageState.sortKey = "date";
  pageState.sortDir = "desc";
  pageState.sortSeed = 0;
  pageState.search = "";
  pageState.d = {};
  pageState.perfId = null;
  pageState.perfTab = null;
  pageState.perfEndpoint = null;
});

describe("applyAddressFilters", () => {
  it("reads the list-source layer", () => {
    const changed = applyAddressFilters(
      "subscribed",
      "?endpoint=https%3A%2F%2Fbox.test%2Fgraphql"
    );

    expect(pageState.sourceEndpoint).toBe("https://box.test/graphql");
    expect(changed.sourceChanged).toBe(true);
  });

  it("reports a layer the next address drops", () => {
    pageState.sourceEndpoint = "https://a.test/graphql";

    const changed = applyAddressFilters("subscribed", "");

    expect(pageState.sourceEndpoint).toBeNull();
    expect(changed.sourceChanged).toBe(true);
  });

  it("does not read the retired cache parameter", () => {
    // The cache scope is a criterion now; a stale `cached=` is not read.
    pageState.cacheOnly = null;
    applyAddressFilters("subscribed", "?cached=1");
    expect(pageState.cacheOnly).toBeNull();
  });

  it("still applies the other page layers", () => {
    const changed = applyAddressFilters(
      "subscribed",
      "?upcoming=1&state=wanted&q=abc&sort=duration&dir=asc"
    );

    // The window and the scene state are criteria now (`c=`); a retired
    // parameter is simply not read.
    expect(pageState.includeUpcoming).toBeNull();
    expect(pageState.sceneState).toBe("normal");
    expect(pageState.search).toBe("abc");
    expect(pageState.sortKey).toBe("duration");
    expect(pageState.sortDir).toBe("asc");
    expect(changed.searchChanged).toBe(true);
    expect(changed.sortChanged).toBe(true);
  });
});

describe("following the address on an entity page", () => {
  it("re-applies a tab switch without reading the subscription feed", () => {
    // The performer page reads its own row and profile now, so its address
    // changes must not re-read the feed for a header it no longer uses.
    pageState.view = "perfFilter";
    pageState.perfId = "perf-tab-datasets";
    pageState.perfTab = "scenes";
    pageState.perfEndpoint = "https://stashdb.org/graphql";
    pageState.d = {};
    window.history.replaceState(
      {},
      "",
      "/plugins/stashDiscoverLite/performer/perf-tab-datasets/scenes?endpoint=https%3A%2F%2Fstashdb.org%2Fgraphql"
    );
    syncViewFromLocation();

    switchPerfTab("recent");
    syncViewFromLocation();

    expect(window.location.pathname).toContain(
      "/performer/perf-tab-datasets/recent"
    );
    expect(viewDataKeys("perfFilter")).toEqual([]);
    expect(pageState.sourceEndpoint).toBe("https://stashdb.org/graphql");
  });
});
