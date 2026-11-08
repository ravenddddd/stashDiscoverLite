// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  endpointFromSearch,
  pathForView,
  performerIdFromPath,
  viewFromPath,
} from "@/discover/page";
import { pageState } from "@/discover/state";

describe("the Discover page's address", () => {
  it("reads a view from the path", () => {
    expect(viewFromPath("/plugins/stashDiscoverLite")).toBe("overview");
    expect(viewFromPath("/plugins/stashDiscoverLite/")).toBe("overview");
    expect(viewFromPath("/plugins/stashDiscoverLite/latest")).toBe("latest");
    expect(viewFromPath("/plugins/stashDiscoverLite/settings")).toBe(
      "settings"
    );
  });

  it("tolerates a deployment prefix", () => {
    expect(viewFromPath("/stash/plugins/stashDiscoverLite/trending")).toBe(
      "trending"
    );
  });

  it("falls back to the overview for an unknown segment", () => {
    expect(viewFromPath("/plugins/stashDiscoverLite/nope")).toBe("overview");
    expect(viewFromPath("/elsewhere")).toBe("overview");
  });

  it("routes one performer to a page of their own", () => {
    expect(viewFromPath("/plugins/stashDiscoverLite/performer/abc")).toBe(
      "perfFilter"
    );
    expect(
      performerIdFromPath("/plugins/stashDiscoverLite/performer/abc")
    ).toBe("abc");
    expect(performerIdFromPath("/plugins/stashDiscoverLite/performers")).toBe(
      null
    );
    pageState.perfGroup = { performer: { stashId: "abc" }, items: [] };
    pageState.perfEndpoint = null;
    expect(pathForView("perfFilter")).toBe(
      "/plugins/stashDiscoverLite/performer/abc"
    );
    pageState.perfEndpoint = "https://javstash.org/graphql";
    expect(pathForView("perfFilter")).toBe(
      "/plugins/stashDiscoverLite/performer/abc?endpoint=https%3A%2F%2Fjavstash.org%2Fgraphql"
    );
    expect(
      endpointFromSearch("?endpoint=https%3A%2F%2Fjavstash.org%2Fgraphql")
    ).toBe("https://javstash.org/graphql");
  });

  it("builds the address for a view", () => {
    expect(pathForView("overview")).toBe("/plugins/stashDiscoverLite");
    expect(pathForView("latest")).toBe("/plugins/stashDiscoverLite/latest");
  });
});
