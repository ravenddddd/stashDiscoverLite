/**
 * The one thing the data layer cannot own by itself: repainting is the
 * renderer's job, so it is handed in instead of being imported back (which
 * would be a cycle). The shared box rate limiter lives in `api/boxes.ts`,
 * next to the requests it throttles.
 */
export { boxRateLimiter } from "@/api/boxes";

let repaint: (() => void) | null = null;

/** Registers `renderTabContent`; called once at bundle load. */
export function setTabDataRenderer(render: () => void): void {
  repaint = render;
}

/** Repaint the tab. A no-op until `main.ts` has wired the renderer. */
export function requestTabRepaint(): void {
  repaint?.();
}
