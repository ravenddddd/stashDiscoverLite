// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { probeImage, probeVideo } from "@/lib/media-probe";

/**
 * A minimal `Image`: the `src` setter decides the outcome, the way a real one
 * answers from the network after the property is assigned.
 */
class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(value: string) {
    if (value === "https://ok/1.jpg") {
      queueMicrotask(() => this.onload?.());
    } else if (value === "https://refused/1.jpg") {
      queueMicrotask(() => this.onerror?.());
    }
  }
}

/** jsdom's video never loads; the `src` setter plays the outcome instead. */
function stubVideo(outcome: (video: HTMLVideoElement) => void): void {
  const real = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
    const element = real(tag) as HTMLElement;
    if (tag === "video") {
      Object.defineProperty(element, "src", {
        configurable: true,
        set() {
          queueMicrotask(() => outcome(element as HTMLVideoElement));
        },
      });
    }
    return element;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the browser-side media probe", () => {
  it("resolves true when the image loads", async () => {
    vi.stubGlobal("Image", FakeImage);
    await expect(probeImage("https://ok/1.jpg")).resolves.toBe(true);
  });

  it("resolves false when the image is refused", async () => {
    vi.stubGlobal("Image", FakeImage);
    await expect(probeImage("https://refused/1.jpg")).resolves.toBe(false);
  });

  it("resolves false when the host never answers", async () => {
    vi.stubGlobal("Image", FakeImage);
    vi.useFakeTimers();
    const answer = probeImage("https://slow/1.jpg", 6000);
    await vi.advanceTimersByTimeAsync(6000);
    await expect(answer).resolves.toBe(false);
  });

  it("resolves true when the video metadata loads", async () => {
    stubVideo((video) => video.onloadedmetadata?.(new Event("loadedmetadata")));
    await expect(probeVideo("https://ok/1.mp4")).resolves.toBe(true);
  });

  it("resolves false when the video is refused", async () => {
    stubVideo((video) => video.onerror?.(new Event("error")));
    await expect(probeVideo("https://refused/1.mp4")).resolves.toBe(false);
  });
});
