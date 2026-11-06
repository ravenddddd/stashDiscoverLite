/**
 * Overlay behaviour shared by the scene modal and the discover page's dialogs.
 */

/**
 * Keep a wheel gesture from escaping a dialog.
 *
 * `overscroll-behavior: contain` only stops a scroll container at its edge;
 * when the content is shorter than the container it is not a scroll container
 * at all, and the wheel reaches the page behind (or triggers pull-to-refresh).
 * The scroll container is looked up per event because some dialogs rebuild
 * their content.
 */
export function guardScrollChain(overlay: HTMLElement): void {
  overlay.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey) return; // trackpad pinch, not ours
      const delta = event.deltaY;
      if (!delta) return;
      const body = overlay.querySelector<HTMLElement>(
        ".sdr-modal-body, .sdr-dp-modal-body"
      );
      const range = body ? body.scrollHeight - body.clientHeight : 0;
      if (range <= 1) {
        event.preventDefault();
        return;
      }
      const atEdge =
        delta < 0 ? body!.scrollTop <= 0 : body!.scrollTop >= range - 1;
      if (atEdge) event.preventDefault();
    },
    { passive: false }
  );
}

/**
 * Close a Bootstrap modal on a backdrop click, without the drag misfire.
 *
 * React-Bootstrap closes on any click whose target is the `.modal` element,
 * which includes the press-inside / release-outside gesture. This guards the
 * same way `bindOverlayClose` does — the press must start on the backdrop, stay
 * within 8px and finish within 700ms — and swallows every backdrop-targeted
 * click so the component's own handler cannot close on a drag.
 *
 * `backdrop="static"` is the caller's half of the contract: it keeps
 * React-Bootstrap from acting on the click before this runs.
 */
export function bindModalBackdropClose(
  modal: HTMLElement,
  close: () => void
): () => void {
  let downOn = false;
  let startX = 0;
  let startY = 0;
  let startedAt = 0;

  const onPointerDown = (event: PointerEvent) => {
    downOn = event.target === modal;
    startX = event.clientX;
    startY = event.clientY;
    startedAt = Date.now();
  };

  const onClick = (event: MouseEvent) => {
    if (event.target !== modal) return;
    event.stopPropagation();
    if (event.detail === 0 || !downOn) return;
    if (Math.abs(event.clientX - startX) > 8) return;
    if (Math.abs(event.clientY - startY) > 8) return;
    if (Date.now() - startedAt > 700) return;
    close();
  };

  modal.addEventListener("pointerdown", onPointerDown, true);
  modal.addEventListener("click", onClick, true);
  return () => {
    modal.removeEventListener("pointerdown", onPointerDown, true);
    modal.removeEventListener("click", onClick, true);
  };
}

/**
 * Close on a backdrop click, without the press-drag-release misfire.
 *
 * A click's target is the common ancestor of mousedown/mouseup, so pressing
 * inside the dialog and releasing on the backdrop would look like a click on
 * the backdrop. Requiring the press to start there, a small movement and a
 * short hold fixes it; keyboard-triggered clicks (detail === 0) never close.
 */
export function bindOverlayClose(
  overlay: HTMLElement,
  close: () => void
): void {
  let downOn = false;
  let startX = 0;
  let startY = 0;
  let startedAt = 0;

  overlay.addEventListener(
    "pointerdown",
    (event) => {
      downOn = event.target === overlay;
      startX = event.clientX;
      startY = event.clientY;
      startedAt = Date.now();
    },
    true
  );

  overlay.addEventListener("click", (event) => {
    if (event.detail === 0) return;
    if (event.target !== overlay || !downOn) return;
    if (Math.abs(event.clientX - startX) > 8) return;
    if (Math.abs(event.clientY - startY) > 8) return;
    if (Date.now() - startedAt > 700) return;
    close();
  });
}
