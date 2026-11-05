/**
 * The two things the data layer cannot own by itself.
 *
 * Repainting is the renderer's job, and one rate limiter is shared with the
 * find/import paths that still live in `main.ts`, so both are handed in instead
 * of being imported back (which would be a cycle).
 */
import { createRateLimiter } from "../../../lib/http";

let repaint: (() => void) | null = null;

/** Registers `renderTabContent`; called once at bundle load. */
export function setTabDataRenderer(render: () => void): void {
  repaint = render;
}

/** Repaint the tab. A no-op until `main.ts` has wired the renderer. */
export function requestTabRepaint(): void {
  repaint?.();
}

/** The standing box limit: three in flight, 300 ms apart. */
export const boxRateLimiter = createRateLimiter(3, 300);
