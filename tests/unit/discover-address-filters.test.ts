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
  it("reads the cache and list-source layers", () => {
    const changed = applyAddressFilters(
      "subscribed",
      "?cached=1&endpoint=https%3A%2F%2Fbox.test%2Fgraphql"
    );

    expect(pageState.cacheOnly).toBe(true);
    expect(pageState.sourceEndpoint).toBe("https://box.test/graphql");
    expect(changed.cacheOnlyChanged).toBe(true);
    expect(changed.sourceChanged).toBe(true);
  });

  it("reports a layer the next address drops", () => {
    pageState.cacheOnly = true;
    pageState.sourceEndpoint = "https://a.test/graphql";

    const changed = applyAddressFilters("subscribed", "");

    expect(pageState.cacheOnly).toBeNull();
    expect(pageState.sourceEndpoint).toBeNull();
    expect(changed.cacheOnlyChanged).toBe(true);
    expect(changed.sourceChanged).toBe(true);
  });

  it("still applies the other page layers", () => {
    const changed = applyAddressFilters(
      "subscribed",
      "?upcoming=1&state=wanted&q=abc&sort=duration&dir=asc"
    );

    expect(pageState.includeUpcoming).toBe(true);
    expect(pageState.sceneState).toBe("wanted");
    expect(pageState.search).toBe("abc");
    expect(pageState.sortKey).toBe("duration");
    expect(pageState.sortDir).toBe("asc");
    expect(changed.upcomingChanged).toBe(true);
    expect(changed.sceneStateChanged).toBe(true);
    expect(changed.searchChanged).toBe(true);
    expect(changed.sortChanged).toBe(true);
  });
});

describe("following the address on an entity page", () => {
  it("keeps its datasets when a tab switch re-applies the address", () => {
    // The tab switch drops the page layers, and the address it writes still
    // names the entity's own source (`?endpoint=`); the read that followed
    // that diff cleared the subscription dataset, which the header needs, so the whole page
    // blanked and re-read. The entity list follows its filters itself.
    pageState.view = "perfFilter";
    pageState.perfId = "perf-tab-datasets";
    pageState.perfTab = "scenes";
    pageState.perfEndpoint = "https://stashdb.org/graphql";
    pageState.d = { subscribed: { since: null } };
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
    expect(pageState.d.subscribed).toBeDefined();
    expect(pageState.sourceEndpoint).toBe("https://stashdb.org/graphql");
  });
});
