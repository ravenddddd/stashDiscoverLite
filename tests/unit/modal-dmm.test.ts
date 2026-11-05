import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DMM_MAX_IMAGES,
  contentIdFromR18Url,
  dmmEnumerated,
  dmmGalleryUrl,
  dmmJsonUrls,
  dmmShotUrl,
  deriveContentId,
  fetchDmmGalleryJson,
  padDmmContentId,
  probeDmmByEnumeration,
  probeDmmImage,
} from "@/features/modal/dmm";

const behaviours = new Map<string, "ok" | "small" | "error" | "never">();

class StubImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 0;
  naturalHeight = 0;

  set src(url: string) {
    const behaviour = behaviours.get(url) ?? "error";
    if (behaviour === "never") return;
    if (behaviour === "ok") {
      this.naturalWidth = 800;
      this.naturalHeight = 600;
      setTimeout(() => this.onload?.(), 0);
      return;
    }
    if (behaviour === "small") {
      this.naturalWidth = 90;
      this.naturalHeight = 90;
      setTimeout(() => this.onload?.(), 0);
      return;
    }
    setTimeout(() => this.onerror?.(), 0);
  }
}

beforeEach(() => {
  behaviours.clear();
  vi.stubGlobal("Image", StubImage);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("content ids", () => {
  it("derives a padded id from a code", () => {
    expect(deriveContentId("OFJE-614")).toBe("ofje00614");
    expect(deriveContentId("abc-12")).toBe("abc00012");
    expect(deriveContentId("nope")).toBeNull();
    expect(deriveContentId(null)).toBeNull();
  });

  it("reads the id from an r18 url", () => {
    expect(
      contentIdFromR18Url(
        "https://r18.dev/videos/vod/movies/detail/-/id=ofje00614/"
      )
    ).toBe("ofje00614");
    expect(contentIdFromR18Url("https://example.test")).toBeNull();
  });

  it("pads only the numeric suffix", () => {
    expect(padDmmContentId("OFJE-614")).toBe("OFJE-614");
    expect(padDmmContentId("ofje614")).toBe("ofje00614");
    expect(padDmmContentId("")).toBe("");
  });
});

describe("shot urls", () => {
  it("rebuilds the full-size shot beside the thumbnail", () => {
    expect(
      dmmShotUrl({
        image_full: "https://cdn/a/ofje00614-12.jpg?token=1",
      })
    ).toBe("https://cdn/a/ofje00614jp-12.jpg?token=1");
    expect(dmmShotUrl({ image_thumb: "https://cdn/a/ofje00614jp-3.jpg" })).toBe(
      "https://cdn/a/ofje00614jp-3.jpg"
    );
    expect(dmmShotUrl({ image_full: "https://cdn/a/unmatched.png" })).toBe("");
    expect(dmmShotUrl(null)).toBe("");
  });

  it("builds the enumeration url", () => {
    expect(dmmGalleryUrl("ofje00614", 2)).toBe(
      "https://awsimgsrc.dmm.com/dig/digital/video/ofje00614/ofje00614jp-2.jpg"
    );
  });
});

describe("r18 json", () => {
  it("maps the gallery to full-size shots", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          gallery: [{ image_full: "https://cdn/a/ofje00614-1.jpg" }],
        }),
      }))
    );
    await expect(fetchDmmGalleryJson("ofje00614")).resolves.toEqual([
      "https://cdn/a/ofje00614jp-1.jpg",
    ]);
  });

  it("returns null for an empty gallery, a failed response or a throw", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ gallery: [] }) }))
    );
    await expect(fetchDmmGalleryJson("empty0001")).resolves.toBeNull();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false }))
    );
    await expect(fetchDmmGalleryJson("failed0001")).resolves.toBeNull();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      })
    );
    await expect(fetchDmmGalleryJson("throw00001")).resolves.toBeNull();
  });
});

describe("image probing", () => {
  it("accepts a real shot and rejects the placeholder", async () => {
    behaviours.set("https://img/ok.jpg", "ok");
    behaviours.set("https://img/small.jpg", "small");
    behaviours.set("https://img/bad.jpg", "error");
    await expect(probeDmmImage("https://img/ok.jpg")).resolves.toBe(true);
    await expect(probeDmmImage("https://img/small.jpg")).resolves.toBe(false);
    await expect(probeDmmImage("https://img/bad.jpg")).resolves.toBe(false);
  });

  it("gives up on a slow image", async () => {
    behaviours.set("https://img/slow.jpg", "never");
    vi.useFakeTimers();
    const result = probeDmmImage("https://img/slow.jpg");
    await vi.advanceTimersByTimeAsync(5000);
    await expect(result).resolves.toBe(false);
  });

  it("enumerates in batches until a batch is fully missing", async () => {
    const id = "enum00042";
    for (let n = 1; n <= 3; n++) {
      behaviours.set(dmmGalleryUrl(id, n), "ok");
    }
    const found = await probeDmmByEnumeration(id);
    expect(found).toHaveLength(3);
  });

  it("never probes past the cap", async () => {
    const id = "cap000001";
    for (let n = 1; n <= DMM_MAX_IMAGES; n++) {
      behaviours.set(dmmGalleryUrl(id, n), "ok");
    }
    const found = await probeDmmByEnumeration(id);
    expect(found).toHaveLength(DMM_MAX_IMAGES);
  });
});

describe("the cache", () => {
  it("requests the json once", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ gallery: [] }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    await dmmJsonUrls("cache00001");
    await dmmJsonUrls("cache00001");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps json and enumeration separate", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ gallery: [] }) }))
    );
    const id = "separate01";
    behaviours.set(dmmGalleryUrl(padDmmContentId(id), 1), "ok");

    await expect(dmmJsonUrls(id)).resolves.toBeNull();
    await expect(dmmEnumerated(id)).resolves.toHaveLength(1);
    await expect(dmmEnumerated(id)).resolves.toHaveLength(1);
  });
});
