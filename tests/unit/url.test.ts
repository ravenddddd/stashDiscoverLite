import { afterEach, describe, expect, it, vi } from "vitest";
import { appUrl } from "../../src/lib/url";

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
