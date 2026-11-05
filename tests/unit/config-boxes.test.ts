import { beforeEach, describe, expect, it, vi } from "vitest";
import { callGQL } from "../../src/api/stash";
import { getStashBoxes, resetStashBoxesCache } from "../../src/config/boxes";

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
