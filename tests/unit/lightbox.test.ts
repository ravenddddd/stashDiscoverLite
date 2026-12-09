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

import {
  LightboxBridge,
  openLightbox,
  refreshLightbox,
} from "@/ui/lightbox/lightbox";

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
      onClose: expect.any(Function),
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

  it("gives the lightbox's trailer the native control bar", async () => {
    render(React.createElement(LightboxBridge));
    await act(async () => {
      await Promise.resolve();
    });
    const root = document.createElement("div");
    root.className = "Lightbox";
    const slide = document.createElement("div");
    slide.className = "Lightbox-carousel-image";
    root.appendChild(slide);
    document.body.appendChild(root);
    // jsdom has no media engine: play/pause are the only parts to stub.
    const videofy = (src: string): HTMLVideoElement => {
      const element = document.createElement("video");
      element.setAttribute("src", src);
      element.play = () => Promise.resolve();
      element.pause = () => undefined;
      return element;
    };
    const video = videofy("/plugin/x/a.mp4");
    slide.appendChild(video);
    try {
      openLightbox([{ url: "/plugin/x/a.mp4", video: true }]);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(video.controls).toBe(true);
      expect(video.playsInline).toBe(true);

      // A video mounted later, when the reader pages to it, is caught too.
      const later = videofy("/plugin/x/a.mp4");
      slide.appendChild(later);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(later.controls).toBe(true);
    } finally {
      root.remove();
    }
  });

  it("re-locks the page when Stash's lightbox lets go of it", async () => {
    render(React.createElement(LightboxBridge));
    await act(async () => {
      await Promise.resolve();
    });
    const dialog = document.createElement("div");
    dialog.className = "sdl-scene-dialog";
    document.body.appendChild(dialog);
    document.body.style.overflow = "auto";
    try {
      openLightbox([{ url: "https://x/1.jpg" }]);
      const props = host.show.mock.calls[0]?.[0] as
        | { onClose?: () => void }
        | undefined;
      props?.onClose?.();
      // The lightbox's own cleanup runs first; the dialog's class answers after.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(document.body.style.overflow).toBe("");
    } finally {
      dialog.remove();
      document.body.style.overflow = "";
    }
  });

  it("adds a gallery that lands late to the open lightbox", async () => {
    render(React.createElement(LightboxBridge));
    await act(async () => {
      await Promise.resolve();
    });

    openLightbox(
      [{ url: "https://x/cover.jpg" }, { url: "https://x/1.jpg" }],
      1
    );
    host.show.mockClear();
    expect(
      refreshLightbox([
        { url: "https://x/cover.jpg" },
        { url: "https://x/1.jpg" },
        { url: "https://x/2.jpg" },
      ])
    ).toBe(true);
    expect(host.show).toHaveBeenCalledWith(
      expect.objectContaining({
        images: [
          { paths: { image: "https://x/cover.jpg" } },
          { paths: { image: "https://x/1.jpg" } },
          { paths: { image: "https://x/2.jpg" } },
        ],
        // The image on screen keeps its place as the list grows.
        initialIndex: 1,
      })
    );

    // Once the lightbox is closed, a late gallery is not shown again.
    const props = host.show.mock.calls[0]?.[0] as
      | { onClose?: () => void }
      | undefined;
    props?.onClose?.();
    host.show.mockClear();
    expect(refreshLightbox([{ url: "https://x/3.jpg" }])).toBe(false);
    expect(host.show).not.toHaveBeenCalled();
  });

  it("keeps the page locked while the lightbox writes its way out", async () => {
    render(React.createElement(LightboxBridge));
    await act(async () => {
      await Promise.resolve();
    });
    const dialog = document.createElement("div");
    dialog.className = "sdl-scene-dialog";
    document.body.appendChild(dialog);
    try {
      openLightbox([{ url: "https://x/1.jpg" }]);
      // Stash's lightbox restores the body on its way out; the write must not
      // reach a painted frame.
      document.body.style.overflow = "auto";
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(document.body.style.overflow).toBe("hidden");

      const props = host.show.mock.calls[0]?.[0] as
        | { onClose?: () => void }
        | undefined;
      props?.onClose?.();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(document.body.style.overflow).toBe("");
    } finally {
      document.body.style.overflow = "";
      dialog.remove();
    }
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
