// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const probes = vi.hoisted(() => ({ image: vi.fn() }));

vi.mock("@/lib/media-probe", () => ({
  probeImage: (...args: unknown[]) => probes.image(...args),
}));

import {
  clearHostVerdicts,
  ensureHostVerdict,
  hostnameOf,
  hostVerdict,
  rememberHostVerdict,
  testHost,
} from "@/stores/scraper-network";

beforeEach(() => {
  clearHostVerdicts();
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

  it("remembers an answer without a probe", () => {
    const verdict = rememberHostVerdict("dmm.co.jp", false, 42);
    expect(verdict).toEqual({ ok: false, at: 42 });
    expect(hostVerdict("dmm.co.jp")).toEqual({ ok: false, at: 42 });
  });

  it("forgets the answers when the store is cleared", () => {
    rememberHostVerdict("dmm.co.jp", true);
    clearHostVerdicts();
    expect(hostVerdict("dmm.co.jp")).toBeUndefined();
  });
});
