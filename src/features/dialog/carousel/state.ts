/**
 * The scene dialog's carousel state: the visible image list and the viewed
 * index.
 *
 * A zustand store, which is the standard shape the rest of the plugin's new
 * stores follow: one module per store, actions on the store, and a selector
 * for React. `useCarousel.getState()` is how non-React code (the controller)
 * reads and writes it, so nothing mutates the object directly.
 *
 * The image list is assembled in `features/dialog/controller.ts` (catalog
 * images, then the r18 shots the backend returns).
 */
import { create } from "zustand";

/** Whether the backend found a shot gallery; `off` is the media master switch. */
export type ShotsState = "unknown" | "none" | "found" | "off";

/** The cause and rule behind an empty gallery, translated at render. */
export interface CarouselNoShots {
  reason: "empty" | "nosource" | "withheld";
  rule: string;
}

/** The preview trailer: its source URL and the local file once downloaded. */
export interface CarouselTrailer {
  external: string;
  local: string;
  endpoint: string;
  sceneId: string;
}

interface CarouselStore {
  images: string[];
  index: number;
  shots: ShotsState;
  /** Why the corner says "no shots", for its tooltip; null when unknown. */
  noShots: CarouselNoShots | null;
  trailer: CarouselTrailer | null;
  /** A fresh scene: one provisional image, no shot knowledge yet. */
  reset(images: string[]): void;
  /** The backend answered: "none" drives the corner label, `noShots` its tip. */
  setShots(state: ShotsState, noShots?: CarouselNoShots | null): void;
  /** Replaces the list, keeping the viewed image when it still exists. */
  setImages(images: string[]): void;
  /** The backend found a trailer slide for this scene. */
  setTrailer(trailer: CarouselTrailer | null): void;
  /** The trailer's local file landed. */
  setTrailerLocal(local: string): void;
  /** Moves to a slide; a no-op when it is already there. */
  select(index: number): void;
}

export const useCarousel = create<CarouselStore>((set, get) => ({
  images: [],
  index: 0,
  shots: "unknown",
  noShots: null,
  trailer: null,

  reset(images) {
    set({
      images,
      index: 0,
      shots: "unknown",
      noShots: null,
      trailer: null,
    });
  },

  setShots(shots, noShots = null) {
    const current = get().noShots;
    const next = noShots ?? null;
    const changed =
      get().shots !== shots ||
      current?.reason !== next?.reason ||
      current?.rule !== next?.rule;
    if (changed) set({ shots, noShots: next });
  },

  setImages(images) {
    set((state) => ({
      images,
      index: state.index >= images.length ? 0 : state.index,
    }));
  },

  setTrailer(trailer) {
    set({ trailer });
  },

  setTrailerLocal(local) {
    const trailer = get().trailer;
    if (trailer && trailer.local !== local) {
      set({ trailer: { ...trailer, local } });
    }
  },

  select(index) {
    if (get().index !== index) set({ index });
  },
}));
