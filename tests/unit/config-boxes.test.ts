import { beforeEach, describe, expect, it, vi } from "vitest";
import { callGQL } from "../../src/api/stash";
import {
  boxKey,
  getStashBoxes,
  resetStashBoxesCache,
} from "../../src/config/boxes";

vi.mock("../../src/api/stash", () => ({ callGQL: vi.fn() }));
const mockCallGQL = vi.mocked(callGQL);

beforeEach(() => {
  mockCallGQL.mockReset();
  resetStashBoxesCache();
});

describe("getStashBoxes", () => {
  it("returns the configured boxes", async () => {
    mockCallGQL.mockResolvedValue({
      configuration: {
        general: {
          stashBoxes: [
            { name: "StashDB", endpoint: "https://stashdb.org/graphql" },
          ],
        },
      },
    });

    await expect(getStashBoxes()).resolves.toEqual([
      { name: "StashDB", endpoint: "https://stashdb.org/graphql" },
    ]);
  });

  it("drops entries without an endpoint", async () => {
    mockCallGQL.mockResolvedValue({
      configuration: {
        general: {
          stashBoxes: [
            { name: "Broken" },
            { name: "Fine", endpoint: "https://box.example/graphql" },
          ],
        },
      },
    });

    await expect(getStashBoxes()).resolves.toEqual([
      { name: "Fine", endpoint: "https://box.example/graphql" },
    ]);
  });

  it("treats a missing configuration as no boxes", async () => {
    mockCallGQL.mockResolvedValue({});
    await expect(getStashBoxes()).resolves.toEqual([]);
  });

  it("ignores ThePornDB sources and says so", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockCallGQL.mockResolvedValue({
      configuration: {
        general: {
          stashBoxes: [
            { name: "StashDB", endpoint: "https://stashdb.org/graphql" },
            { name: "TPDB", endpoint: "https://api.theporndb.net/graphql" },
          ],
        },
      },
    });

    await expect(getStashBoxes()).resolves.toEqual([
      { name: "StashDB", endpoint: "https://stashdb.org/graphql" },
    ]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("reads the list once and caches it", async () => {
    mockCallGQL.mockResolvedValue({
      configuration: { general: { stashBoxes: [] } },
    });

    await getStashBoxes();
    await getStashBoxes();
    expect(mockCallGQL).toHaveBeenCalledTimes(1);

    resetStashBoxesCache();
    await getStashBoxes();
    expect(mockCallGQL).toHaveBeenCalledTimes(2);
  });
});

describe("boxKey", () => {
  it("accepts the configuration's spelling", () => {
    expect(boxKey({ endpoint: "https://x/graphql", api_key: "a" })).toBe("a");
  });

  it("accepts the discover page's spelling", () => {
    expect(boxKey({ endpoint: "https://x/graphql", apiKey: "b" })).toBe("b");
  });

  it("prefers api_key when both are present", () => {
    expect(
      boxKey({ endpoint: "https://x/graphql", api_key: "a", apiKey: "b" })
    ).toBe("a");
  });

  it("returns an empty string when there is no key", () => {
    expect(boxKey({ endpoint: "https://x/graphql" })).toBe("");
    expect(boxKey(null)).toBe("");
    expect(boxKey(undefined)).toBe("");
  });
});
