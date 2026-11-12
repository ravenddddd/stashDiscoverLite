/**
 * The after-decision choice is a plugin setting, not a browser key: the same
 * reader may use the server from another browser, and a per-browser value read
 * as "the setting was lost".
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
  writes: [] as Array<[string, unknown]>,
}));

vi.mock("@/config/plugin-settings", () => ({
  pluginSettingsSnapshot: () => store.settings,
  writePluginSetting: (key: string, value: unknown) => {
    store.writes.push([key, value]);
    store.settings = { ...store.settings, [key]: value };
    return Promise.resolve();
  },
}));

import {
  afterDecision,
  parseAfterDecision,
  setAfterDecision,
} from "@/config/modal-behavior";

beforeEach(() => {
  store.settings = {};
  store.writes = [];
});

describe("the scene dialog's after-decision behaviour", () => {
  it("closes by default, and while the settings are loading", () => {
    expect(afterDecision()).toBe("close");
  });

  it("reads the saved setting", () => {
    store.settings = { modalAfter: "next" };
    expect(afterDecision()).toBe("next");
    store.settings = { modalAfter: "stay" };
    expect(afterDecision()).toBe("stay");
  });

  it("falls back to closing when the stored value is unknown", () => {
    store.settings = { modalAfter: "explode" };
    expect(afterDecision()).toBe("close");
    expect(parseAfterDecision("explode")).toBe("close");
    expect(parseAfterDecision(undefined)).toBe("close");
  });

  it("writes the setting, and the next decision reads it", async () => {
    await setAfterDecision("next");
    expect(store.writes).toEqual([["modalAfter", "next"]]);
    expect(afterDecision()).toBe("next");
  });
});
