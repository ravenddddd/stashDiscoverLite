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

import { useCarousel } from "@/features/modal/carousel-state";
import { TrailerSlide } from "@/features/modal/ui/carousel";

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
  api.ensureTrailer.mockReset();
  api.downloadTrailer.mockReset();
  api.toast.mockReset();
  useCarousel.getState().reset([]);
  useCarousel.getState().setTrailer({ ...TRAILER });
});

afterEach(() => {
  cleanup();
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
    api.ensureTrailer.mockReturnValue(gate.promise);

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

    expect(api.ensureTrailer).toHaveBeenCalledTimes(1);
    expect(api.downloadTrailer).not.toHaveBeenCalled();
  });
});
