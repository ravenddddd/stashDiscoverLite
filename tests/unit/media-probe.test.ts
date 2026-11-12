// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { probeImage } from "@/lib/media-probe";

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
});
