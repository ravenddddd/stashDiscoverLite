/**
 * The source this browser reads from, when it is not the first one in the
 * settings' order.
 *
 * The pick lives in `localStorage`, so it holds for every tab of this browser
 * and across reloads; another browser or device keeps the settings' own order.
 * It is still not a preference: the order's first enabled source is the
 * default, and choosing that source clears the pick again. A pick that names a
 * source which is gone from the settings, or is switched off there, changes
 * nothing — the order module ignores it.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

const KEY = "SDL:sourcePick";

interface SourcePickStore {
  endpoint: string;
  setEndpoint: (endpoint: string) => void;
}

export const useSourcePick = create<SourcePickStore>()(
  persist(
    (set, get) => ({
      endpoint: "",
      setEndpoint: (endpoint) => {
        if (endpoint === get().endpoint) return;
        set({ endpoint });
      },
    }),
    {
      name: KEY,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ endpoint: state.endpoint }),
    }
  )
);

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === KEY || event.key === null) {
      void useSourcePick.persist.rehydrate();
    }
  });
}

export function sourcePick(): string {
  return useSourcePick.getState().endpoint;
}

export function setSourcePick(endpoint: string): void {
  useSourcePick.getState().setEndpoint(endpoint);
}
