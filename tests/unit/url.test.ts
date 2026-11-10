import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appUrl,
  pageFromSearch,
  withPageParam,
  withSourceParam,
} from "@/lib/url";

function withBase(baseURI: string) {
  vi.stubGlobal("document", { baseURI });
  vi.stubGlobal("location", { origin: new URL(baseURI).origin });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("appUrl", () => {
  it("leaves absolute and special URLs alone", () => {
    withBase("http://stash.local/");
    expect(appUrl("https://stashdb.org/graphql")).toBe(
      "https://stashdb.org/graphql"
    );
    expect(appUrl("//cdn.example/x.png")).toBe("//cdn.example/x.png");
    expect(appUrl("data:image/svg+xml,x")).toBe("data:image/svg+xml,x");
    expect(appUrl("blob:abc")).toBe("blob:abc");
  });

  it("resolves paths against the document base", () => {
    withBase("http://stash.local/");
    expect(appUrl("/graphql")).toBe("http://stash.local/graphql");
    expect(appUrl("graphql")).toBe("http://stash.local/graphql");
  });

  it("keeps the deployment's sub-path", () => {
    withBase("http://stash.local/stash/");
    expect(appUrl("/plugins/x.js")).toBe(
      "http://stash.local/stash/plugins/x.js"
    );
  });

  it("adds the missing slash to a base that has none", () => {
    withBase("http://stash.local/stash");
    expect(appUrl("/plugins/x.js")).toBe(
      "http://stash.local/stash/plugins/x.js"
    );
  });

  it("returns the base for an empty path", () => {
    withBase("http://stash.local/");
    expect(appUrl("")).toBe("http://stash.local/");
    expect(appUrl(null)).toBe("http://stash.local/");
  });
});

describe("the list page in the address", () => {
  it("reads a page, and nothing for page one", () => {
    expect(pageFromSearch("?p=3")).toBe(3);
    expect(pageFromSearch("?p=1")).toBeNull();
    expect(pageFromSearch("?p=0")).toBeNull();
    expect(pageFromSearch("?p=nope")).toBeNull();
    expect(pageFromSearch("")).toBeNull();
  });

  it("writes the page, and drops it for page one", () => {
    expect(withPageParam("/x?p=2", 5)).toBe("/x?p=5");
    expect(withPageParam("/x", 5)).toBe("/x?p=5");
    expect(withPageParam("/x?p=5", 1)).toBe("/x");
    // The other parameters and the hash stay where they were.
    expect(withPageParam("/x?upcoming=0&p=2#top", 3)).toBe(
      "/x?upcoming=0&p=3#top"
    );
    expect(withPageParam("/x?upcoming=0", 1)).toBe("/x?upcoming=0");
  });
});

describe("the source in the address", () => {
  it("writes it, and drops it for null", () => {
    expect(withSourceParam("/x", "https://b/graphql")).toBe(
      "/x?endpoint=https%3A%2F%2Fb%2Fgraphql"
    );
    expect(withSourceParam("/x?p=2", "https://b/graphql")).toBe(
      "/x?p=2&endpoint=https%3A%2F%2Fb%2Fgraphql"
    );
    expect(
      withSourceParam("/x?endpoint=https%3A%2F%2Fa%2Fgraphql&p=2", null)
    ).toBe("/x?p=2");
    expect(withSourceParam("/x#top", "")).toBe("/x#top");
  });
});
