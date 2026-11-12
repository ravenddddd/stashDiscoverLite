// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const probes = vi.hoisted(() => ({ image: vi.fn(), video: vi.fn() }));

vi.mock("@/lib/media-probe", () => ({
  probeImage: (...args: unknown[]) => probes.image(...args),
  probeVideo: (...args: unknown[]) => probes.video(...args),
}));

import {
  HOST_TTL_MS,
  ensureHostVerdict,
  freshHostVerdicts,
  hostOf,
  hostVerdict,
  rememberHost,
  testHost,
} from "@/lib/scraper-network";

beforeEach(() => {
  localStorage.clear();
  probes.image.mockReset();
  probes.video.mockReset();
  vi.unstubAllGlobals();
});

describe("the per-host scraper verdict", () => {
  it("reads the host of a media URL", () => {
    expect(hostOf("https://pics.dmm.co.jp/a.jpg")).toBe("pics.dmm.co.jp");
    expect(hostOf("not a url")).toBe("");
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

  it("probes a trailer with the video path", async () => {
    probes.video.mockResolvedValue(false);

    await testHost(
      "cc3001.dmm.co.jp",
      "https://cc3001.dmm.co.jp/p.mp4",
      "video"
    );

    expect(probes.video).toHaveBeenCalledWith("https://cc3001.dmm.co.jp/p.mp4");
    expect(hostVerdict("cc3001.dmm.co.jp")?.ok).toBe(false);
  });

  it("falls back to the host root when there is no sample", async () => {
    const fetchMock = vi.fn().mockResolvedValue({});
    vi.stubGlobal("fetch", fetchMock);

    const verdict = await testHost("dmm.co.jp");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://dmm.co.jp/",
      expect.objectContaining({ mode: "no-cors" })
    );
    expect(verdict.ok).toBe(true);
  });

  it("treats a rejected host root as blocked", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("no route")));

    expect((await testHost("blocked.example")).ok).toBe(false);
  });

  it("ignores a verdict older than a day", () => {
    rememberHost("dmm.co.jp", true, Date.now() - HOST_TTL_MS - 1);
    expect(hostVerdict("dmm.co.jp")).toBeUndefined();
    expect(freshHostVerdicts()).toEqual({});

    rememberHost("dmm.co.jp", false);
    expect(hostVerdict("dmm.co.jp")?.ok).toBe(false);
  });
});
