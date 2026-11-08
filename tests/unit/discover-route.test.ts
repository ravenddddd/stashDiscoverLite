// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { pathForView, viewFromPath } from "@/discover/page";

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

  it("builds the address for a view", () => {
    expect(pathForView("overview")).toBe("/plugins/stashDiscoverLite");
    expect(pathForView("latest")).toBe("/plugins/stashDiscoverLite/latest");
    expect(pathForView("perfFilter")).toBe("/plugins/stashDiscoverLite");
  });
});
