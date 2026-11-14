// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const probes = vi.hoisted(() => ({ image: vi.fn() }));

vi.mock("@/lib/media-probe", () => ({
  probeImage: (...args: unknown[]) => probes.image(...args),
}));

import {
  HOST_TTL_MS,
  ensureHostVerdict,
  freshHostVerdicts,
  hostnameOf,
  hostVerdict,
  rememberHost,
  testHost,
} from "@/lib/scraper-network";

beforeEach(() => {
  localStorage.clear();
  probes.image.mockReset();
});

describe("the per-host scraper verdict", () => {
  it("reads the host of a media URL", () => {
    expect(hostnameOf("https://pics.dmm.co.jp/a.jpg")).toBe("pics.dmm.co.jp");
    expect(hostnameOf("not a url")).toBe("");
  });

  it("stores a sample's answer and reuses it", async () => {
    probes.image.mockResolvedValue(true);

    const verdict = await testHost(
      "pics.dmm.co.jp",
      "https://pics.dmm.co.jp/a.jpg"
    );

    expect(verdict.ok).toBe(true);
    expect(probes.image).toHaveBeenCalledWith("https://pics.dmm.co.jp/a.jpg");
    expect(hostVerdict("pics.dmm.co.jp")?.ok).toBe(true);

    probes.image.mockClear();
    expect(
      await ensureHostVerdict("pics.dmm.co.jp", "https://pics.dmm.co.jp/a.jpg")
    ).toBe(true);
    expect(probes.image).not.toHaveBeenCalled();
  });

  it("leaves a host unchecked when there is no sample to load", async () => {
    expect((await testHost("dmm.co.jp", "")).ok).toBe(false);
    expect(hostVerdict("dmm.co.jp")).toBeUndefined();
  });

  it("ignores a verdict older than a day", () => {
    rememberHost("dmm.co.jp", true, Date.now() - HOST_TTL_MS - 1);
    expect(hostVerdict("dmm.co.jp")).toBeUndefined();
    expect(freshHostVerdicts()).toEqual({});

    rememberHost("dmm.co.jp", false);
    expect(hostVerdict("dmm.co.jp")?.ok).toBe(false);
  });
});
