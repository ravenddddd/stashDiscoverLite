/**
 * The scene modal's carousel state: the visible image list and the viewed
 * index.
 *
 * A zustand store, which is the standard shape the rest of the plugin's new
 * stores follow: one module per store, actions on the store, and a selector
 * for React. `useCarousel.getState()` is how non-React code (the controller)
 * reads and writes it, so nothing mutates the object directly.
 *
 * The image list is assembled in `features/modal/controller.ts` (catalog
 * images, then the r18 shots the backend returns).
 */
import { create } from "zustand";

/** Whether the backend found an r18 shot gallery for this scene. */
export type ShotsState = "unknown" | "none" | "found";

/** The preview trailer: its source URL and the local file once downloaded. */
export interface CarouselTrailer {
  external: string;
  local: string;
  endpoint: string;
  sceneId: string;
  /**
   * The rule's policy: `auto` plays the source and falls back to a download
   * when the browser cannot; `always` downloads before the first play.
   */
  cache: "auto" | "always";
}

interface CarouselStore {
  images: string[];
  index: number;
  shots: ShotsState;
  trailer: CarouselTrailer | null;
  /** A fresh scene: one provisional image, no shot knowledge yet. */
  reset(images: string[]): void;
  /** The backend answered: "none" drives the corner label. */
  setShots(state: ShotsState): void;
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
  trailer: null,

  reset(images) {
    set({ images, index: 0, shots: "unknown", trailer: null });
  },

  setShots(shots) {
    if (get().shots !== shots) set({ shots });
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
