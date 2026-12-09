/**
 * Copied from Stash, ui/v2.5/src/utils/keyboard.ts
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the event type is structural, because the copied components
 * type their handlers plainly rather than through React's namespace.
 */
export function keyboardClickHandler(onClick: () => void) {
  return (event: { key: string }): void => {
    if (event.key === "Enter" || event.key === " ") onClick();
  };
}
