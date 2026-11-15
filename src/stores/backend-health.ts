/**
 * Whether the Python half answered.
 *
 * The plugin's data path is the backend, so a missing interpreter is a
 * different state from a list with no rows: every surface reads this store
 * instead of rendering an empty list. `unknown` is the first frame, before
 * the startup probe answers.
 */
import { create } from "zustand";

export type BackendHealth = "unknown" | "ok" | "missing";

interface BackendHealthStore {
  health: BackendHealth;
  setHealth: (health: BackendHealth) => void;
}

export const useBackendHealth = create<BackendHealthStore>((set) => ({
  health: "unknown",
  setHealth: (health) => set({ health }),
}));

export function getBackendHealth(): BackendHealth {
  return useBackendHealth.getState().health;
}

export function setBackendHealth(health: BackendHealth): void {
  useBackendHealth.getState().setHealth(health);
}
