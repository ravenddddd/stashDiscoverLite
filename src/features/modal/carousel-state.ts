/**
 * The scene modal's carousel state: the visible image list and the viewed
 * index.
 *
 * The image list is assembled in `main.ts` (catalog images, then the r18 shots
 * the backend returns); it mutates this object and calls `publishCarousel`, and
 * the React carousel reads it.
 */

export interface CarouselState {
  images: string[];
  index: number;
}

export const carouselState: CarouselState = {
  images: [],
  index: 0,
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

/** A fresh scene: one provisional image. */
export function resetCarousel(images: string[]): void {
  carouselState.images = images;
  carouselState.index = 0;
  publishCarousel();
}

/** Replaces the list, keeping the viewed image when it still exists. */
export function setCarouselImages(images: string[]): void {
  carouselState.images = images;
  if (carouselState.index >= images.length) carouselState.index = 0;
  publishCarousel();
}
