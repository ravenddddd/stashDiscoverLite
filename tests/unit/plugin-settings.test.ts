/**
 * `configurePlugin` replaces the whole settings map, so two overlapping
 * read-modify-write passes can drop one key. The store serializes the writes;
 * these tests hold one write open while the next starts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callGQL } from "@/api/stash";
import {
  readPluginSettings,
  resetPluginSettingsCache,
  writePluginSetting,
} from "@/config/plugin-settings";

vi.mock("@/api/stash", () => ({ callGQL: vi.fn() }));
const mockCallGQL = vi.mocked(callGQL);

let server: Record<string, unknown>;
let failNextWrite = false;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeEach(() => {
  resetPluginSettingsCache();
  server = { existing: "kept" };
  failNextWrite = false;
  mockCallGQL.mockReset();
  mockCallGQL.mockImplementation(
    async (query: string, variables?: Record<string, unknown>) => {
      if (!query.includes("configurePlugin")) {
        await delay(5);
        return {
          configuration: {
            plugins: { stashDiscoverLite: { ...server } },
          },
        };
      }
      const input = (variables?.input ?? {}) as Record<string, unknown>;
      await delay(5);
      if (failNextWrite) {
        failNextWrite = false;
        throw new Error("boom");
      }
      server = { ...input };
      return {};
    }
  );
});

describe("writePluginSetting", () => {
  it("keeps both keys when two writes overlap", async () => {
    await Promise.all([
      writePluginSetting("first", 1),
      writePluginSetting("second", 2),
    ]);

    // Without the queue both passes read {existing} and the later response
    // replaces the map, losing one key.
    expect(server).toEqual({ existing: "kept", first: 1, second: 2 });
    expect(await readPluginSettings()).toEqual({
      existing: "kept",
      first: 1,
      second: 2,
    });
  });

  it("does not block the next write when one fails", async () => {
    failNextWrite = true;
    await expect(writePluginSetting("first", 1)).rejects.toThrow("boom");
    await writePluginSetting("second", 2);

    expect(server).toEqual({ existing: "kept", second: 2 });
  });
});
