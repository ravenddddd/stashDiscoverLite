/**
 * What the scene dialog does once a scene has been marked wanted or ignored.
 *
 * A reading preference, so it lives in the browser rather than in the plugin's
 * server settings: it describes how the reader works through a list, not how
 * the server behaves. The tab and the Discover page share one value.
 */
export type AfterDecision = "close" | "stay" | "next";

const KEY = "SDR:modalAfter";
const DEFAULT: AfterDecision = "close";

/** The saved choice, or "close" (the behaviour before the setting existed). */
export function afterDecision(): AfterDecision {
  try {
    const value = localStorage.getItem(KEY);
    if (value === "close" || value === "stay" || value === "next") {
      return value;
    }
  } catch {
    // A blocked store only costs the preference.
  }
  return DEFAULT;
}

export function setAfterDecision(value: AfterDecision): void {
  try {
    localStorage.setItem(KEY, value);
  } catch (error) {
    console.warn("[SDR] modal preference not saved:", error);
  }
}
