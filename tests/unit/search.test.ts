// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  searchByFromSearch,
  searchFromSearch,
  searchNeedsCache,
  withSearchByParam,
  withSearchParam,
} from "@/config/search";

describe("searchFromSearch", () => {
  it("reads the trimmed query", () => {
    expect(searchFromSearch("?q=hello")).toBe("hello");
    expect(searchFromSearch("?mode=recent&q=%E6%9D%B1%E4%BA%AC")).toBe("東京");
    expect(searchFromSearch("?q=%20%20pad%20")).toBe("pad");
  });

  it("names nothing when the address has no query", () => {
    expect(searchFromSearch("")).toBeNull();
    expect(searchFromSearch("?mode=newest")).toBeNull();
    expect(searchFromSearch("?q=%20%20")).toBeNull();
  });
});

describe("withSearchParam", () => {
  it("writes the query, keeping the rest of the address", () => {
    expect(withSearchParam("/f?mode=newest&p=3", "alpha")).toBe(
      "/f?mode=newest&p=3&q=alpha"
    );
    expect(withSearchParam("/f?q=old", "")).toBe("/f");
    expect(withSearchParam("/f?q=old", "  new  ")).toBe("/f?q=new");
  });
});

describe("search field helpers", () => {
  it("reads title or code, defaulting to code", () => {
    expect(searchByFromSearch("?q=x&by=title")).toBe("title");
    expect(searchByFromSearch("?q=x&by=code")).toBe("code");
    expect(searchByFromSearch("?q=x")).toBe("code");
  });

  it("writes only a non-default field", () => {
    expect(withSearchByParam("/f?q=x", "title")).toBe("/f?q=x&by=title");
    expect(withSearchByParam("/f?q=x&by=title", "code")).toBe("/f?q=x");
  });
});

describe("searchNeedsCache", () => {
  it("only makes the source-backed views read the store", () => {
    expect(searchNeedsCache("newest", "alpha")).toBe(true);
    expect(searchNeedsCache("trending", "alpha")).toBe(true);
    expect(searchNeedsCache("newest", "")).toBe(false);
    expect(searchNeedsCache("latest", "alpha")).toBe(false);
    expect(searchNeedsCache("cached", "alpha")).toBe(false);
  });
});
