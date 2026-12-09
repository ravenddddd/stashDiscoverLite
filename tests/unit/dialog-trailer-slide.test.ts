// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- untyped on purpose
import { act } from "react";
import { cleanup, render } from "@testing-library/react";

const api = vi.hoisted(() => ({
  ensureTrailer: vi.fn(),
  downloadTrailer: vi.fn(),
  toast: vi.fn(),
  play: vi.fn(() => Promise.resolve()),
  pause: vi.fn(),
}));

vi.mock("@/api/catalog", () => ({
  ensureTrailer: (...args: unknown[]) => api.ensureTrailer(...args),
  downloadTrailer: (...args: unknown[]) => api.downloadTrailer(...args),
}));

vi.mock("@/ui/toast", () => ({
  toast: (...args: unknown[]) => api.toast(...args),
}));

vi.mock("@/lib/image-cache", () => ({
  localImage: () => undefined,
}));

const settingsApi = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
}));
vi.mock("@/ui/hooks/use-plugin-settings", () => ({
  usePluginSettings: () => settingsApi.current,
}));

import { useCarousel } from "@/features/dialog/carousel/state";
import { TrailerSlide } from "@/features/dialog/carousel/trailer";

const TRAILER = {
  external: "https://cdn.test/a.mp4",
  local: "",
  endpoint: "https://box.test/graphql",
  sceneId: "a",
};

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

async function flush(turns = 10): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

function playButton(container: HTMLElement): HTMLButtonElement {
  return container.querySelector(".sdl-carousel-trailer") as HTMLButtonElement;
}

beforeEach(() => {
  settingsApi.current = {};
  api.play.mockClear();
  api.pause.mockClear();
  // jsdom has no media playback; the video element only has to be told.
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    configurable: true,
    value: api.play,
  });
  Object.defineProperty(HTMLMediaElement.prototype, "pause", {
    configurable: true,
    value: api.pause,
  });
  api.ensureTrailer.mockReset();
  api.downloadTrailer.mockReset();
  api.toast.mockReset();
  useCarousel.getState().reset([]);
  useCarousel.getState().setTrailer({ ...TRAILER });
});

afterEach(() => {
  cleanup();
});

describe("TrailerSlide's playback settings", () => {
  const LOCAL = "/plugin/x/assets/cache/trailers/a.mp4";

  function localTrailer(): void {
    useCarousel.getState().reset([LOCAL]);
    useCarousel.getState().setTrailer({ ...TRAILER, local: LOCAL });
  }

  it("starts on its own and stays quiet unless the reader says otherwise", async () => {
    localTrailer();
    const view = render(React.createElement(TrailerSlide, { url: LOCAL }));
    await flush();
    expect(api.play).toHaveBeenCalledTimes(1);
    const video = view.container.querySelector("video");
    expect(video?.muted).toBe(true);
    expect(video?.hasAttribute("autoplay")).toBe(true);
    view.unmount();
  });

  it("waits for a click when autoplay is off", async () => {
    settingsApi.current = { trailerAutoplay: false };
    localTrailer();
    const view = render(React.createElement(TrailerSlide, { url: LOCAL }));
    await flush();
    expect(api.play).not.toHaveBeenCalled();
    const video = view.container.querySelector("video");
    expect(video?.hasAttribute("autoplay")).toBe(false);
    view.unmount();
  });

  it("plays with sound when the reader turned the mute off", async () => {
    settingsApi.current = { trailerMuted: false };
    localTrailer();
    const view = render(React.createElement(TrailerSlide, { url: LOCAL }));
    await flush();
    expect(view.container.querySelector("video")?.muted).toBe(false);
    view.unmount();
  });
});

describe("TrailerSlide's in-flight answers", () => {
  it("drops the answer after the slide is gone", async () => {
    const gate = deferred<{ status: string; url: string }>();
    api.ensureTrailer.mockReturnValue(gate.promise);

    const view = render(
      React.createElement(TrailerSlide, { url: TRAILER.external })
    );
    act(() => playButton(view.container).click());
    view.unmount();

    gate.resolve({
      status: "ok",
      url: "/plugin/stashDiscoverLite/assets/cache/trailers/a.mp4",
    });
    await flush();

    expect(useCarousel.getState().trailer?.local).toBe("");
    expect(api.toast).not.toHaveBeenCalled();
  });

  it("does not write one scene's file onto another scene's trailer", async () => {
    const gate = deferred<{ status: string; url: string }>();
    api.ensureTrailer.mockImplementation(
      (_endpoint: unknown, sceneId: unknown) =>
        sceneId === "b" ? new Promise(() => undefined) : gate.promise
    );

    const view = render(
      React.createElement(TrailerSlide, { url: TRAILER.external })
    );
    act(() => playButton(view.container).click());

    // The dialog moved to scene B while A's answer was in flight.
    act(() => {
      useCarousel.getState().setTrailer({
        external: "https://cdn.test/b.mp4",
        local: "",
        endpoint: TRAILER.endpoint,
        sceneId: "b",
      });
    });

    gate.resolve({
      status: "ok",
      url: "/plugin/stashDiscoverLite/assets/cache/trailers/a.mp4",
    });
    await flush();

    expect(useCarousel.getState().trailer?.sceneId).toBe("b");
    expect(useCarousel.getState().trailer?.local).toBe("");
    expect(api.toast).not.toHaveBeenCalled();
    view.unmount();
  });

  it("plays its video only while its slide is the one on screen", async () => {
    useCarousel.getState().reset(["/plugin/x/assets/cache/trailers/a.mp4"]);
    useCarousel.getState().setTrailer({
      ...TRAILER,
      local: "/plugin/x/assets/cache/trailers/a.mp4",
    });

    const view = render(
      React.createElement(TrailerSlide, {
        url: "/plugin/x/assets/cache/trailers/a.mp4",
      })
    );
    await flush();
    expect(api.play).toHaveBeenCalledTimes(1);

    // The reader steps to the cover: the carousel keeps this slide mounted.
    act(() => {
      useCarousel.getState().select(1);
    });
    await flush();
    expect(api.pause).toHaveBeenCalled();

    // Coming back resumes it.
    const before = api.play.mock.calls.length;
    act(() => {
      useCarousel.getState().select(0);
    });
    await flush();
    expect(api.play.mock.calls.length).toBeGreaterThan(before);
    view.unmount();
  });

  it("shows a running download when the dialog comes back", async () => {
    api.ensureTrailer.mockResolvedValue({
      status: "downloading",
      bytes: 1024,
      total: 4096,
    });

    const view = render(
      React.createElement(TrailerSlide, { url: TRAILER.external })
    );
    await flush();

    expect(api.ensureTrailer).toHaveBeenCalledWith(
      TRAILER.endpoint,
      TRAILER.sceneId,
      TRAILER.external,
      false
    );
    expect(
      view.container.querySelector(".sdl-carousel-trailer-bar")
    ).not.toBeNull();
    // The running job is the one being watched; no second one is queued.
    expect(api.downloadTrailer).not.toHaveBeenCalled();
    view.unmount();
  });

  it("takes a download that finished while the dialog was closed", async () => {
    const local = "/plugin/x/assets/cache/trailers/a.mp4";
    api.ensureTrailer.mockResolvedValue({ status: "ok", url: local });

    const view = render(
      React.createElement(TrailerSlide, { url: TRAILER.external })
    );
    await flush();

    expect(useCarousel.getState().trailer?.local).toBe(local);
    expect(api.downloadTrailer).not.toHaveBeenCalled();
    view.unmount();
  });

  it("leaves a ready download to the play button on open", async () => {
    api.ensureTrailer.mockResolvedValue({ status: "ready" });

    const view = render(
      React.createElement(TrailerSlide, { url: TRAILER.external })
    );
    await flush();

    expect(
      view.container.querySelector(".sdl-carousel-trailer-play")
    ).not.toBeNull();
    expect(api.downloadTrailer).not.toHaveBeenCalled();
    view.unmount();
  });

  it("retries a failed download with force and resumes it", async () => {
    // The mount probe: nothing in flight yet.
    api.ensureTrailer.mockResolvedValue({ status: "ready" });
    const view = render(
      React.createElement(TrailerSlide, { url: TRAILER.external })
    );
    await flush();

    // The first click meets the backend's stored failure.
    api.ensureTrailer.mockResolvedValueOnce({
      status: "error",
      error: "incomplete trailer",
    });
    act(() => playButton(view.container).click());
    await flush();
    expect(api.toast).toHaveBeenCalled();
    expect(api.downloadTrailer).not.toHaveBeenCalled();

    // The retry asks past the backoff, and the download carries the flag so
    // it resumes from the bytes the failed transfer left.
    api.ensureTrailer.mockResolvedValueOnce({
      status: "ready",
      source: TRAILER.external,
    });
    act(() => playButton(view.container).click());
    await flush();

    const calls = api.ensureTrailer.mock.calls;
    const lastEnsure = calls[calls.length - 1] ?? [];
    expect(lastEnsure[3]).toBe(true);
    expect(api.downloadTrailer).toHaveBeenCalledWith(
      TRAILER.endpoint,
      TRAILER.sceneId,
      TRAILER.external,
      true
    );
    view.unmount();
  });

  it("does not queue a download for an unmounted slide", async () => {
    const gate = deferred<{ status: string }>();
    api.ensureTrailer.mockReturnValue(gate.promise);

    const view = render(
      React.createElement(TrailerSlide, { url: TRAILER.external })
    );
    act(() => playButton(view.container).click());
    view.unmount();

    gate.resolve({ status: "ready" });
    await flush();

    // The mount probe and the click both ask; neither may start a download.
    expect(api.ensureTrailer).toHaveBeenCalled();
    expect(api.downloadTrailer).not.toHaveBeenCalled();
  });
});
