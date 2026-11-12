import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCarousel } from "@/features/modal/carousel-state";

const state = () => useCarousel.getState();

beforeEach(() => {
  state().reset([]);
});

describe("the carousel store", () => {
  it("resets to a fresh scene", () => {
    state().reset(["https://a/1.jpg"]);
    expect(state().images).toEqual(["https://a/1.jpg"]);
    expect(state().index).toBe(0);
    expect(state().shots).toBe("unknown");
  });

  it("carries the trailer and clears it on a fresh scene", () => {
    state().setTrailer({
      external: "https://x/trailer.mp4",
      local: "",
      endpoint: "e",
      sceneId: "s",
      cache: "always",
    });
    expect(state().trailer?.external).toBe("https://x/trailer.mp4");

    state().setTrailerLocal("/plugin/x/assets/cache/trailer.mp4");
    expect(state().trailer?.local).toBe("/plugin/x/assets/cache/trailer.mp4");

    state().reset(["cover.jpg"]);
    expect(state().trailer).toBeNull();
  });

  it("keeps the viewed slide while it still exists", () => {
    state().reset(["a", "b"]);
    state().select(1);
    state().setImages(["a", "b", "c"]);
    expect(state().index).toBe(1);
  });

  it("falls back to the first slide when the list shrinks past it", () => {
    state().reset(["a", "b"]);
    state().select(1);
    state().setImages(["a"]);
    expect(state().index).toBe(0);
  });

  it("notifies subscribers, and only on a real change", () => {
    const listener = vi.fn();
    const off = useCarousel.subscribe(listener);

    state().setShots("none");
    expect(listener).toHaveBeenCalledTimes(1);

    state().setShots("none");
    expect(listener).toHaveBeenCalledTimes(1);

    state().select(0);
    expect(listener).toHaveBeenCalledTimes(1);

    state().select(2);
    expect(listener).toHaveBeenCalledTimes(2);

    off();
    state().select(0);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
