/**
 * The sticky offset the plugin's sticky header needs.
 *
 * Desktop Stash pins its top bar to the top of the screen, so `top: 0` would
 * sit under it; the bar's height goes into `--sdl-stick-top`. On a phone the
 * same bar is pinned to the BOTTOM of the screen (measured 390×844: top 759),
 * so the rule is "fixed and at the top", not "fixed" — `rect.top` makes that
 * independent of orientation, zoom and breakpoints.
 */
export function syncStickyEnv(): void {
  const nav =
    document.querySelector("nav.top-nav") ??
    document.querySelector("nav.navbar");
  if (!nav) return;
  const rect = nav.getBoundingClientRect();
  // Height 0 means the script ran before the SPA laid out; do not overwrite
  // the last real measurement with 0.
  if (!rect.height) return;
  const pinnedTop =
    getComputedStyle(nav).position !== "static" && rect.top <= 8;
  document.documentElement.style.setProperty(
    "--sdl-stick-top",
    `${pinnedTop ? Math.round(rect.height) : 0}px`
  );
}
