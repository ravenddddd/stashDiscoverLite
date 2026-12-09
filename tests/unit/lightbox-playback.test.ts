// @vitest-environment jsdom
/**
 * What the plugin applies to Stash's lightbox video: the control bar and the
 * mute default, nothing else. Playback is Stash's — overriding its mount timer
 * reliably was not possible, so nothing here plays or pauses — and so are the
 * element's mouse events (keeping Stash's click-to-page rule off the video
 * broke the lightbox's own buttons). Only the plugin's own trailer files are
 * touched; the navigation strip and Stash's own lightboxes keep their way.
 */
import { describe, expect, it, vi } from "vitest";
import {
  applyLightboxTrailers,
  applyTrailerPlayback,
  isTrailerVideo,
} from "@/ui/lightbox/lightbox-playback";

const TRAILER = "/plugin/stashDiscoverLite/assets/cache/trailers/abc.mp4";

interface FakeVideo {
  element: HTMLVideoElement;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
}

function makeVideo(src: string): FakeVideo {
  const element = document.createElement("video");
  element.setAttribute("src", src);
  const play = vi.fn(() => Promise.resolve());
  const pause = vi.fn();
  element.play = play as unknown as HTMLMediaElement["play"];
  element.pause = pause as unknown as HTMLMediaElement["pause"];
  return { element, play, pause };
}

function lightboxWith(...videos: HTMLVideoElement[]): HTMLElement {
  const root = document.createElement("div");
  root.className = "Lightbox";
  const slide = document.createElement("div");
  slide.className = "Lightbox-carousel-image";
  for (const video of videos) slide.appendChild(video);
  root.appendChild(slide);
  return root;
}

describe("isTrailerVideo", () => {
  it("matches the relative path the plugin hands over", () => {
    const { element } = makeVideo(TRAILER);
    expect(isTrailerVideo(element, [TRAILER])).toBe(true);
  });

  it("matches an absolute src by its path", () => {
    const { element } = makeVideo(`http://stash.local:9998${TRAILER}`);
    expect(isTrailerVideo(element, [TRAILER])).toBe(true);
  });

  it("does not match another video, or an empty list", () => {
    const { element } = makeVideo(
      "/plugin/stashDiscoverLite/assets/shots/1.jpg"
    );
    expect(isTrailerVideo(element, [TRAILER])).toBe(false);
    expect(isTrailerVideo(element, [])).toBe(false);
  });
});

describe("applyTrailerPlayback", () => {
  it("mutes the trailer and gives it the control bar", () => {
    const { element } = makeVideo(TRAILER);
    applyTrailerPlayback(element, true);
    expect(element.controls).toBe(true);
    expect(element.playsInline).toBe(true);
    expect(element.muted).toBe(true);
  });

  it("leaves the sound on when the setting says so", () => {
    const { element } = makeVideo(TRAILER);
    applyTrailerPlayback(element, false);
    expect(element.muted).toBe(false);
  });

  it("leaves playback to Stash", () => {
    const { element, play, pause } = makeVideo(TRAILER);
    applyTrailerPlayback(element, true);
    // Stash's mount timer starts the video; the plugin neither starts nor
    // stops it, so its control bar always answers the reader.
    expect(play).not.toHaveBeenCalled();
    expect(pause).not.toHaveBeenCalled();
  });

  it("applies once per element, so a later unmute survives", () => {
    const { element } = makeVideo(TRAILER);
    applyTrailerPlayback(element, true);
    element.muted = false;
    applyTrailerPlayback(element, true);
    expect(element.muted).toBe(false);
  });
});

describe("applyLightboxTrailers", () => {
  it("touches the main slide's trailer only", () => {
    const main = makeVideo(TRAILER);
    const other = makeVideo("/plugin/stashDiscoverLite/assets/shots/1.jpg");
    const root = lightboxWith(main.element, other.element);
    // The navigation strip is outside the main-slide class.
    const nav = document.createElement("div");
    nav.className = "Lightbox-nav";
    const thumb = makeVideo(TRAILER);
    nav.appendChild(thumb.element);
    root.appendChild(nav);

    applyLightboxTrailers(root, [TRAILER], true);

    expect(main.element.controls).toBe(true);
    expect(main.element.muted).toBe(true);
    expect(other.element.controls).toBe(false);
    expect(thumb.element.controls).toBe(false);
  });
});
