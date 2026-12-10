import { beforeEach, describe, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const write = vi.hoisted(() =>
  vi.fn((..._args: unknown[]) => Promise.resolve())
);

vi.mock("@/config/plugin-settings", () => ({
  readPluginSettings: () => Promise.resolve(settings.current),
  readPluginSettingsOrEmpty: () => Promise.resolve(settings.current),
  writePluginSetting: (...args: unknown[]) => write(...args),
}));

import {
  parseBackendRecords,
  readBackendRecords,
  saveBackendRecords,
  SCRAPER_BACKEND_KEY,
} from "@/config/scraper-backend";

beforeEach(() => {
  settings.current = {};
  write.mockClear();
});

describe("the stored backend verdicts", () => {
  it("parses the JSON string and normalises its entries", () => {
    settings.current = {
      [SCRAPER_BACKEND_KEY]: JSON.stringify({
        "a.test": { ok: true, status: 200, at: 123 },
        "b.test": { ok: "yes", at: "nope" },
        "c.test": null,
      }),
    };

    expect(parseBackendRecords(settings.current)).toEqual({
      "a.test": { ok: true, status: 200, at: 123 },
      "b.test": { ok: false, status: undefined, at: 0 },
    });
  });

  it("treats a missing or corrupt value as nothing checked", () => {
    expect(parseBackendRecords({})).toEqual({});
    expect(parseBackendRecords({ [SCRAPER_BACKEND_KEY]: "{" })).toEqual({});
  });

  it("reads the settings and writes the map as one JSON string", async () => {
    settings.current = {
      [SCRAPER_BACKEND_KEY]: JSON.stringify({
        "a.test": { ok: true, at: 5 },
      }),
    };
    await expect(readBackendRecords()).resolves.toEqual({
      "a.test": { ok: true, status: undefined, at: 5 },
    });

    await saveBackendRecords({ "b.test": { ok: false, status: 0, at: 9 } });
    expect(write).toHaveBeenCalledWith(
      SCRAPER_BACKEND_KEY,
      JSON.stringify({ "b.test": { ok: false, status: 0, at: 9 } })
    );
  });
});
