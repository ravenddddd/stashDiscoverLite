/**
 * Overlay behaviour for the scene modal.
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
