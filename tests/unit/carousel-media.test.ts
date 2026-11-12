/**
 * Which slide the carousel treats as the trailer.
 *
 * The slide list carries the trailer as one more URL, sometimes as the source
 * mp4 and sometimes as the cached local file; both the slide renderer and the
 * indicator strip branch on this answer.
 */
import { describe, expect, it } from "vitest";

import { isTrailerSlide, isVideo } from "@/features/modal/carousel-media";

const trailer = {
  external: "https://cdnp.test/shoot/1/trailer/1_trailer_low.mp4",
  local: "/plugin/stashDiscover-ravend/assets/cache/trailers/a.mp4",
};

describe("isTrailerSlide", () => {
  it("recognizes the trailer's source URL", () => {
    expect(isTrailerSlide(trailer.external, trailer)).toBe(true);
  });

  it("recognizes the cached local file", () => {
    expect(isTrailerSlide(trailer.local, trailer)).toBe(true);
  });

  it("recognizes an mp4 without a trailer record", () => {
    expect(isTrailerSlide("https://cdn.test/a.mp4", null)).toBe(true);
    expect(isVideo("https://cdn.test/a.mp4?t=1")).toBe(true);
  });

  it("leaves stills and empty slots alone", () => {
    expect(isTrailerSlide("https://cdn.test/a.jpg", trailer)).toBe(false);
    expect(isTrailerSlide("https://cdn.test/a.jpg", null)).toBe(false);
    expect(isTrailerSlide("", trailer)).toBe(false);
    expect(isVideo("https://cdn.test/a.jpg")).toBe(false);
  });
});
