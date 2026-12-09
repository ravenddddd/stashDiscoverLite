// @vitest-environment jsdom
/**
 * The entity page's portrait placeholder.
 *
 * Stash floats the picture beside the header text; an <img> with no height
 * yet puts that text at the left edge and moves it when the picture arrives.
 * The component's job is to report "still loading" honestly — the box is held
 * open by a class the stylesheet sizes — and to stop reporting it on load, on
 * error, and to report it again for a new source.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { setLocale } from "@/lib/i18n";
import { DetailImage } from "@/native/components/Shared/DetailImage";
import { installReactDom } from "./helpers/react-dom";

beforeEach(() => {
  localStorage.clear();
  setLocale("");
  installReactDom();
});

afterEach(cleanup);

function image(src = "https://box.test/a.jpg") {
  return React.createElement(DetailImage, {
    className: "performer",
    src,
    alt: "A",
  });
}

function spinner(container: HTMLElement): Element | null {
  return container.querySelector(".sdl-detail-image-spinner");
}

describe("DetailImage while the picture downloads", () => {
  it("marks the image pending and holds a spinner in its box", () => {
    const { container } = render(image());
    const img = container.querySelector("img") as HTMLImageElement;
    expect(img.className).toContain("sdl-detail-image");
    expect(img.className).toContain("is-pending");
    expect(img.className).toContain("performer");
    expect(spinner(container)).not.toBeNull();
  });

  it("settles on load", () => {
    const { container } = render(image());
    const img = container.querySelector("img") as HTMLImageElement;
    fireEvent.load(img);
    expect(img.className).not.toContain("is-pending");
    expect(spinner(container)).toBeNull();
  });

  it("settles on error too — a broken picture is not still coming", () => {
    const { container } = render(image());
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    expect(spinner(container)).toBeNull();
  });

  it("settles when the picture was already in the browser's cache", () => {
    // A portrait the list already drew (or a local asset) can finish before
    // this component mounts; `load` never fires again, so the placeholder
    // must read the image's own state instead of waiting for the event.
    const descriptor = Object.getOwnPropertyDescriptor(
      HTMLImageElement.prototype,
      "complete"
    );
    Object.defineProperty(HTMLImageElement.prototype, "complete", {
      configurable: true,
      get: () => true,
    });
    const { container } = render(image());
    expect(spinner(container)).toBeNull();
    if (descriptor) {
      Object.defineProperty(HTMLImageElement.prototype, "complete", descriptor);
    } else {
      delete (HTMLImageElement.prototype as unknown as { complete?: boolean })
        .complete;
    }
  });

  it("is pending again for a new source", () => {
    const { container, rerender } = render(image());
    fireEvent.load(container.querySelector("img") as HTMLImageElement);
    rerender(image("https://box.test/b.jpg"));
    expect(spinner(container)).not.toBeNull();
  });
});
