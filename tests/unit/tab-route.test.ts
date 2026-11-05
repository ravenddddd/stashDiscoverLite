import { describe, expect, it, vi } from "vitest";
import {
  discoverPathBase,
  discoverUrl,
  isPerformerPath,
  isStudioPath,
  matchDiscoverPath,
  performerIdFrom,
  replacePathSilently,
  studioIdFrom,
} from "../../src/features/tab/route";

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
});

describe("the Discover address", () => {
  it("builds the base from the entity type", () => {
    expect(discoverPathBase("performer", "12")).toBe("/performers/12");
    expect(discoverPathBase("studio", "3")).toBe("/studios/3");
    expect(discoverPathBase(undefined, "5")).toBe("/performers/5");
    expect(discoverPathBase("performer", null)).toBe("");
  });

  it("appends and drops the discover segment", () => {
    expect(discoverUrl("/performers/12", true)).toBe("/performers/12/discover");
    expect(discoverUrl("/performers/12", false)).toBe("/performers/12");
  });

  it("parses only the exact discover link", () => {
    expect(matchDiscoverPath("/performers/12/discover")).toEqual({
      kind: "performer",
      id: "12",
    });
    expect(matchDiscoverPath("/studios/3/discover/")).toEqual({
      kind: "studio",
      id: "3",
    });
    expect(matchDiscoverPath("/performers/12/scenes")).toBeNull();
    expect(matchDiscoverPath("/performers/12/discover/extra")).toBeNull();
  });
});

describe("replacePathSilently", () => {
  it("calls the native prototype, not the patched history method", () => {
    const calls: unknown[][] = [];
    const patched = vi.fn();
    const win = {
      location: { pathname: "/performers/12" },
      history: { state: { key: "abc" }, replaceState: patched },
      History: {
        prototype: {
          replaceState: (...args: unknown[]) => calls.push(args),
        },
      },
    };

    replacePathSilently("/performers/12/discover", win as unknown as Window);

    expect(calls).toEqual([[{ key: "abc" }, "", "/performers/12/discover"]]);
    expect(patched).not.toHaveBeenCalled();
  });

  it("does nothing when the address already matches", () => {
    const replaceState = vi.fn();
    replacePathSilently("/performers/12", {
      location: { pathname: "/performers/12" },
      history: { state: null, replaceState },
    } as unknown as Window);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("falls back to history.replaceState without a History constructor", () => {
    const replaceState = vi.fn();
    replacePathSilently("/performers/12/discover", {
      location: { pathname: "/performers/12" },
      history: { state: null, replaceState },
    } as unknown as Window);
    expect(replaceState).toHaveBeenCalledWith(
      null,
      "",
      "/performers/12/discover"
    );
  });
});
