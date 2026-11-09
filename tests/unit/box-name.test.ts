import { afterEach, describe, expect, it } from "vitest";
import { boxNameForEndpoint, setBoxNames } from "@/lib/box-name";

afterEach(() => {
  setBoxNames([]);
});

describe("boxNameForEndpoint", () => {
  it("shows the configured name", () => {
    setBoxNames([{ endpoint: "https://stashdb.org/graphql", name: "My Box" }]);
    expect(boxNameForEndpoint("https://stashdb.org/graphql")).toBe("My Box");
  });

  it("falls back to the host before the configuration is read", () => {
    expect(boxNameForEndpoint("https://stashdb.org/graphql")).toBe(
      "stashdb.org"
    );
  });

  it("uses the caller's name for an endpoint the configuration does not list", () => {
    expect(boxNameForEndpoint("https://box.example/graphql", "Example")).toBe(
      "Example"
    );
    expect(boxNameForEndpoint("https://box.example/graphql")).toBe(
      "box.example"
    );
  });

  it("forgets the names when the configuration is reset", () => {
    setBoxNames([{ endpoint: "https://stashdb.org/graphql", name: "My Box" }]);
    setBoxNames([]);
    expect(boxNameForEndpoint("https://stashdb.org/graphql")).toBe(
      "stashdb.org"
    );
  });
});
