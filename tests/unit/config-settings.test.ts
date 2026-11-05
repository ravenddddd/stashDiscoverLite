import { beforeEach, describe, expect, it, vi } from "vitest";
import { callGQL } from "../../src/api/stash";
import { getPluginSettings } from "../../src/config/settings";

vi.mock("../../src/api/stash", () => ({ callGQL: vi.fn() }));
const mockCallGQL = vi.mocked(callGQL);

beforeEach(() => {
  mockCallGQL.mockReset();
});

describe("getPluginSettings", () => {
  it("returns this plugin's own settings", async () => {
    mockCallGQL.mockResolvedValue({
      configuration: {
        plugins: {
          "stashDiscover-ravend": { recentDays: "30" },
          mangaTools: { fields: true },
        },
      },
    });

    await expect(getPluginSettings()).resolves.toEqual({ recentDays: "30" });
  });

  it("returns an empty object when the plugin has no settings", async () => {
    mockCallGQL.mockResolvedValue({
      configuration: { plugins: { mangaTools: {} } },
    });
    await expect(getPluginSettings()).resolves.toEqual({});
  });

  it("returns an empty object when there is no plugin map", async () => {
    mockCallGQL.mockResolvedValue({});
    await expect(getPluginSettings()).resolves.toEqual({});
  });
});
