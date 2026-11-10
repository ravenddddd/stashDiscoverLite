import { describe, expect, it } from "vitest";
import { boxWebBase } from "@/lib/box-url";

describe("box web URLs", () => {
  it("uses the endpoint origin", () => {
    expect(boxWebBase("https://stashdb.org/graphql")).toBe(
      "https://stashdb.org"
    );
  });

  it("trims a malformed endpoint by hand", () => {
    expect(boxWebBase("not a url/graphql/")).toBe("not a url");
    expect(boxWebBase("example.test/")).toBe("example.test");
  });
});
