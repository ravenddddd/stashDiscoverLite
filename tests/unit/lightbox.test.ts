// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- untyped on purpose
import { act } from "react";
import { cleanup, render } from "@testing-library/react";

const host = vi.hoisted(() => ({ show: vi.fn() }));

vi.mock("@/native/plugin-api", () => ({
  pluginApi: () => ({ hooks: { useLightbox: () => host.show } }),
}));

import { LightboxBridge, openLightbox } from "@/ui/lightbox";

afterEach(() => {
  cleanup();
  host.show.mockReset();
});

describe("the native lightbox bridge", () => {
  it("does nothing before the bridge reaches the provider", () => {
    expect(openLightbox([{ url: "https://x/1.jpg" }])).toBe(false);
    expect(host.show).not.toHaveBeenCalled();
  });

  it("opens on the gallery at the clicked screenshot", async () => {
    render(React.createElement(LightboxBridge));
    await act(async () => {
      await Promise.resolve();
    });

    expect(
      openLightbox([{ url: "https://x/1.jpg" }, { url: "https://x/2.jpg" }], 1)
    ).toBe(true);
    expect(host.show).toHaveBeenCalledWith({
      images: [
        { paths: { image: "https://x/1.jpg" } },
        { paths: { image: "https://x/2.jpg" } },
      ],
      initialIndex: 1,
      showNavigation: true,
      slideshowEnabled: false,
    });
  });

  it("marks the trailer as a video, which Stash plays in place", async () => {
    render(React.createElement(LightboxBridge));
    await act(async () => {
      await Promise.resolve();
    });

    openLightbox(
      [
        { url: "/plugin/x/assets/cache/shots/1.jpg" },
        { url: "/plugin/x/assets/cache/trailers/a.mp4", video: true },
      ],
      1
    );
    expect(host.show).toHaveBeenCalledWith(
      expect.objectContaining({
        images: [
          { paths: { image: "/plugin/x/assets/cache/shots/1.jpg" } },
          {
            paths: { image: "/plugin/x/assets/cache/trailers/a.mp4" },
            visual_files: [
              {
                __typename: "VideoFile",
                path: "/plugin/x/assets/cache/trailers/a.mp4",
                width: 0,
                height: 0,
                video_codec: "h264",
              },
            ],
          },
        ],
        initialIndex: 1,
      })
    );
  });

  it("clamps an index past the gallery and drops empty URLs", async () => {
    render(React.createElement(LightboxBridge));
    await act(async () => {
      await Promise.resolve();
    });

    openLightbox(
      [{ url: "https://x/1.jpg" }, { url: "" }, { url: "https://x/2.jpg" }],
      9
    );
    expect(host.show).toHaveBeenCalledWith(
      expect.objectContaining({
        images: [
          { paths: { image: "https://x/1.jpg" } },
          { paths: { image: "https://x/2.jpg" } },
        ],
        initialIndex: 1,
      })
    );
  });
});
