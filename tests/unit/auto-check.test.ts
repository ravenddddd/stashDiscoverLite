import { beforeEach, describe, expect, it, vi } from "vitest";

const writePluginSetting = vi.hoisted(() =>
  vi.fn(async (..._args: [string, unknown]) => undefined)
);
vi.mock("@/config/plugin-settings", () => ({
  writePluginSetting: (...args: [string, unknown]) =>
    writePluginSetting(...args),
}));

import {
  autoCheckKey,
  autoFingerprint,
  isAutoArmed,
  readAutoCheck,
  setAutoArmed,
} from "@/features/settings/sources/auto-check";

const values = ["http://qb:8080", "u", "p", "qbittorrent"];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("the auto-check fingerprint", () => {
  it("is stable for the same values", () => {
    expect(autoFingerprint(values)).toBe(autoFingerprint([...values]));
  });

  it("changes when any value changes", () => {
    const base = autoFingerprint(values);
    for (let index = 0; index < values.length; index += 1) {
      const changed = values.slice();
      changed[index] = "other";
      expect(autoFingerprint(changed)).not.toBe(base);
    }
  });
});

describe("the stored armed state", () => {
  it("is absent when the key is missing or malformed", () => {
    expect(readAutoCheck({}, "qbAutoCheck")).toBeNull();
    expect(readAutoCheck({ qbAutoCheck: "yes" }, "qbAutoCheck")).toBeNull();
    expect(readAutoCheck(null, "qbAutoCheck")).toBeNull();
  });

  it("namespaces the key per integration", () => {
    expect(autoCheckKey("qb")).toBe("qbAutoCheck");
    expect(autoCheckKey("jackett")).toBe("jackettAutoCheck");
  });

  it("is armed only for the configuration it was written for", () => {
    const settings = {
      qbAutoCheck: {
        armed: true,
        config: autoFingerprint(values),
        at: 1,
      },
    };
    expect(isAutoArmed(settings, "qbAutoCheck", autoFingerprint(values))).toBe(
      true
    );
    expect(
      isAutoArmed(
        settings,
        "qbAutoCheck",
        autoFingerprint(["http://qb:8080", "u", "other", "qbittorrent"])
      )
    ).toBe(false);
    // A Jackett state does not arm the downloader, even with the same values.
    expect(
      isAutoArmed(settings, "jackettAutoCheck", autoFingerprint(values))
    ).toBe(false);
  });

  it("is not armed when the flag is false", () => {
    const settings = {
      qbAutoCheck: {
        armed: false,
        config: autoFingerprint(values),
        at: 1,
      },
    };
    expect(isAutoArmed(settings, "qbAutoCheck", autoFingerprint(values))).toBe(
      false
    );
  });

  it("writes one settings key with the fingerprint", async () => {
    await setAutoArmed("jackettAutoCheck", true, autoFingerprint(values));
    expect(writePluginSetting).toHaveBeenCalledWith("jackettAutoCheck", {
      armed: true,
      config: autoFingerprint(values),
      at: expect.any(Number),
    });
  });
});
