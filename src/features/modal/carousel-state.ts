/**
 * The scene modal's carousel state: the visible image list, the viewed index
 * and the DMM gallery probe's status.
 *
 * The probing logic still lives in `main.ts`; it mutates this object and calls
 * `publishCarousel`, and the React carousel reads it.
 */

export interface GalleryState {
  cid: string | null;
  loading: boolean;
  tried: boolean;
  empty: boolean;
  found: number;
  jumpTo: string;
  jumped: boolean;
}

export interface CarouselState {
  images: string[];
  index: number;
  gallery: GalleryState;
}

export const carouselState: CarouselState = {
  images: [],
  index: 0,
  gallery: {
    cid: null,
    loading: false,
    tried: false,
    empty: false,
    found: 0,
    jumpTo: "",
    jumped: false,
  },
};

let revision = 0;
const listeners = new Set<() => void>();

export function getCarouselRevision(): number {
  return revision;
}

export function subscribeCarousel(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishCarousel(): void {
  revision++;
  for (const listener of listeners) listener();
}

/** A fresh scene: one provisional image, no gallery knowledge. */
export function resetCarousel(images: string[]): void {
  carouselState.images = images;
  carouselState.index = 0;
  carouselState.gallery = {
    cid: null,
    loading: false,
    tried: false,
    empty: false,
    found: 0,
    jumpTo: "",
    jumped: false,
  };
  publishCarousel();
}

/** Replaces the list, keeping the viewed image when it still exists. */
export function setCarouselImages(images: string[]): void {
  carouselState.images = images;
  if (carouselState.index >= images.length) carouselState.index = 0;
  publishCarousel();
}
