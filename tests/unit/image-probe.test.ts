import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { probeUrl } from "@/lib/image-probe";

interface FakeImage {
  onload: (() => void) | null;
  onerror: (() => void) | null;
  src: string;
}

let behaviour: "ok" | "error" | "never";

class StubImage implements FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;

  set src(_value: string) {
    if (behaviour === "ok") setTimeout(() => this.onload?.(), 0);
    else if (behaviour === "error") setTimeout(() => this.onerror?.(), 0);
  }
}

beforeEach(() => {
  vi.stubGlobal("Image", StubImage);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("probeUrl", () => {
  it("reports a loadable image", async () => {
    behaviour = "ok";
    await expect(probeUrl("https://img/ok.jpg")).resolves.toBe("ok");
  });

  it("reports a broken image", async () => {
    behaviour = "error";
    await expect(probeUrl("https://img/bad.jpg")).resolves.toBe("error");
  });

  it("distinguishes a timeout from a failure", async () => {
    behaviour = "never";
    vi.useFakeTimers();
    const result = probeUrl("https://img/slow.jpg", 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toBe("timeout");
  });

  it("rejects an empty url immediately", async () => {
    await expect(probeUrl("")).resolves.toBe("error");
  });
});
