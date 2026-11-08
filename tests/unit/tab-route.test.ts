import { describe, expect, it, vi } from "vitest";
import {
  discoverPageUrl,
  discoverPathBase,
  discoverTabRequested,
  discoverUrl,
  isPerformerPath,
  isStudioPath,
  isTagPath,
  pageFromSearch,
  performerIdFrom,
  replaceUrlSilently,
  studioIdFrom,
  tagIdFrom,
} from "@/features/tab/route";

describe("page detection", () => {
  it("recognises performer pages in the path and in the hash", () => {
    expect(isPerformerPath({ pathname: "/performers/12" })).toBe(true);
    expect(isPerformerPath({ pathname: "/performer/12" })).toBe(true);
    expect(isPerformerPath({ pathname: "/", hash: "#/performers/12" })).toBe(
      true
    );
    expect(isPerformerPath({ pathname: "/scenes/12" })).toBe(false);
  });

  it("reads the id from the path first, then the hash", () => {
    expect(performerIdFrom({ pathname: "/performers/12/scenes" })).toBe("12");
    expect(performerIdFrom({ pathname: "/", hash: "#/performers/7" })).toBe(
      "7"
    );
    expect(performerIdFrom({ pathname: "/performers/abc" })).toBeNull();
  });

  it("does the same for studios", () => {
    expect(isStudioPath({ pathname: "/studios/3" })).toBe(true);
    expect(isStudioPath({ pathname: "/studios" })).toBe(false);
    expect(studioIdFrom({ pathname: "/", hash: "#/studio/9" })).toBe("9");
    expect(studioIdFrom({ pathname: "/performers/1" })).toBeNull();
  });

  it("does the same for tags", () => {
    expect(isTagPath({ pathname: "/tags/45" })).toBe(true);
    expect(isTagPath({ pathname: "/tag/45" })).toBe(true);
    expect(isTagPath({ pathname: "/tags" })).toBe(false);
    expect(tagIdFrom({ pathname: "/", hash: "#/tags/7" })).toBe("7");
    expect(tagIdFrom({ pathname: "/performers/1" })).toBeNull();
  });
});

describe("the Discover address", () => {
  it("builds the base from the entity type", () => {
    expect(discoverPathBase("performer", "12")).toBe("/performers/12");
    expect(discoverPathBase("studio", "3")).toBe("/studios/3");
    expect(discoverPathBase("tag", "45")).toBe("/tags/45");
    expect(discoverPathBase(undefined, "5")).toBe("/performers/5");
    expect(discoverPathBase("performer", null)).toBe("");
  });

  it("marks the address with a query parameter", () => {
    expect(discoverUrl("/performers/12", true)).toBe(
      "/performers/12?tab=discover"
    );
    expect(discoverUrl("/performers/12", false)).toBe("/performers/12");
  });

  it("carries the page in native list form", () => {
    expect(discoverPageUrl("/performers/12", 1)).toBe(
      "/performers/12?tab=discover"
    );
    expect(discoverPageUrl("/performers/12", 5)).toBe(
      "/performers/12?tab=discover&p=5"
    );
    expect(pageFromSearch("?tab=discover&p=5")).toBe(5);
    expect(pageFromSearch("?p=1")).toBeNull();
    expect(pageFromSearch("?tab=discover")).toBeNull();
    expect(pageFromSearch("?p=abc")).toBeNull();
  });

  it("recognises the marker and nothing else", () => {
    expect(discoverTabRequested("?tab=discover")).toBe(true);
    expect(discoverTabRequested("?tab=scenes")).toBe(false);
    expect(discoverTabRequested("")).toBe(false);
  });
});

describe("replaceUrlSilently", () => {
  it("calls the native prototype, not the patched history method", () => {
    const calls: unknown[][] = [];
    const patched = vi.fn();
    const win = {
      location: { pathname: "/performers/12", search: "" },
      history: { state: { key: "abc" }, replaceState: patched },
      History: {
        prototype: {
          replaceState: (...args: unknown[]) => calls.push(args),
        },
      },
    };

    replaceUrlSilently("/performers/12?tab=discover", win as unknown as Window);

    expect(calls).toEqual([
      [{ key: "abc" }, "", "/performers/12?tab=discover"],
    ]);
    expect(patched).not.toHaveBeenCalled();
  });

  it("does nothing when the address already matches", () => {
    const replaceState = vi.fn();
    replaceUrlSilently("/performers/12?tab=discover", {
      location: { pathname: "/performers/12", search: "?tab=discover" },
      history: { state: null, replaceState },
    } as unknown as Window);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("falls back to history.replaceState without a History constructor", () => {
    const replaceState = vi.fn();
    replaceUrlSilently("/performers/12?tab=discover", {
      location: { pathname: "/performers/12", search: "" },
      history: { state: null, replaceState },
    } as unknown as Window);
    expect(replaceState).toHaveBeenCalledWith(
      null,
      "",
      "/performers/12?tab=discover"
    );
  });

  it("does not mistake the plugin's own performer page for a native one", () => {
    expect(
      isPerformerPath({
        pathname: "/plugins/stashDiscoverLite/performer/77a1eac8-aa6e",
      })
    ).toBe(false);
    expect(
      isStudioPath({
        pathname: "/plugins/stashDiscoverLite/performer/77a1eac8-aa6e",
      })
    ).toBe(false);
  });
});
