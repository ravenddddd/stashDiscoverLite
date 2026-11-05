import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  IMG_FAIL_KEY,
  IMG_FAIL_TTL,
  animUrl,
  clearAllImgFail,
  clearImgFail,
  hostOf,
  imgFailTs,
  imgFailed,
  markImgFailed,
  riskyFirst,
} from "../../src/stores/image-fail";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => map.clear(),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

const NOW = 1_800_000_000_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubGlobal("sessionStorage", memoryStorage());
  vi.stubGlobal("location", { href: "http://stash.local/" });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("URL classification", () => {
  it("spots animated images", () => {
    expect(animUrl("https://x/a.gif")).toBe(true);
    expect(animUrl("https://x/a.webp?t=1")).toBe(true);
    expect(animUrl("https://x/a.jpg")).toBe(false);
  });

  it("reads the host, with a fallback for nonsense", () => {
    expect(hostOf("https://cdn.example/a.jpg")).toBe("cdn.example");
    expect(hostOf("http://host:8080/a")).toBe("host:8080");

    // An unparseable base is the case the fallback exists for.
    vi.stubGlobal("location", { href: "not a url" });
    expect(hostOf("::::")).toBe("");
  });

  it("flags a first image that is animated or on another host", () => {
    expect(riskyFirst(["https://a/1.gif", "https://a/2.jpg"])).toBe(true);
    expect(riskyFirst(["https://a/1.jpg", "https://b/2.jpg"])).toBe(true);
    expect(riskyFirst(["https://a/1.jpg", "https://a/2.jpg"])).toBe(false);
    expect(riskyFirst(["https://a/1.jpg"])).toBe(false);
    expect(riskyFirst(null)).toBe(false);
  });
});

describe("the failure cache", () => {
  it("remembers a failure", () => {
    markImgFailed("https://a/1.jpg");
    expect(imgFailed("https://a/1.jpg")).toBe(true);
    expect(imgFailTs("https://a/1.jpg")).toBe(NOW);
  });

  it("forgets it after the TTL and removes the entry", () => {
    markImgFailed("https://a/1.jpg");
    vi.advanceTimersByTime(IMG_FAIL_TTL + 1);

    expect(imgFailed("https://a/1.jpg")).toBe(false);
    expect(imgFailTs("https://a/1.jpg")).toBe(0);
    const stored = JSON.parse(
      sessionStorage.getItem(IMG_FAIL_KEY) || "{}"
    ) as Record<string, number>;
    expect(stored["https://a/1.jpg"]).toBeUndefined();
  });

  it("clears one URL", () => {
    markImgFailed("https://a/1.jpg");
    markImgFailed("https://a/2.jpg");
    clearImgFail("https://a/1.jpg");
    expect(imgFailed("https://a/1.jpg")).toBe(false);
    expect(imgFailed("https://a/2.jpg")).toBe(true);
  });

  it("clears everything", () => {
    markImgFailed("https://a/1.jpg");
    clearAllImgFail();
    expect(imgFailed("https://a/1.jpg")).toBe(false);
  });

  it("reads a corrupt cache as empty", () => {
    sessionStorage.setItem(IMG_FAIL_KEY, "{not json");
    expect(imgFailed("https://a/1.jpg")).toBe(false);
  });
});
