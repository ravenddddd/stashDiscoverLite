/**
 * The scene modal's frame, on Stash's own Bootstrap modal.
 *
 * React-Bootstrap supplies the structure Stash themes expect — the backdrop,
 * the scroll lock, the focus trap, the header/body/footer card colours, the
 * `.close` button — so the dialog follows the active theme, community themes
 * included, instead of carrying its own palette. What stays custom is what the
 * theme has no opinion about: the full-bleed image hero, the arrows outside the
 * dialog, and the gestures (Esc/arrows, swipe, guarded backdrop click).
 *
 * The body itself is built by `main.ts` and mounted into the host below; see
 * `buildModalBody`.
 */
import { bindModalBackdropClose, guardScrollChain } from "@/lib/overlay";
import { t } from "@/lib/i18n";
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { SceneActions } from "./actions";

export interface SceneModalNav {
  index: number;
  count: number;
  /** In the header, so it can update when the detail arrives. */
  title: string;
  /** The source's brand, shown on the "open on source" button. */
  label: string;
}

interface SceneModalState {
  open: boolean;
  /** Bumped on every open/navigation so the body is rebuilt. */
  seq: number;
  nav: SceneModalNav;
}

export interface SceneModalHandlers {
  onClose(): void;
  /** Return true when the move happened (the key press is then consumed). */
  onPrev(): boolean;
  onNext(): boolean;
  /** Builds the sections into the body slot, replacing previous content. */
  mountBody(container: HTMLElement): void;
}

const EMPTY_NAV: SceneModalNav = { index: -1, count: 0, title: "", label: "" };

let state: SceneModalState = {
  open: false,
  seq: 0,
  nav: EMPTY_NAV,
};
let handlers: SceneModalHandlers | null = null;
const listeners = new Set<() => void>();

function publish(next: SceneModalState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function setSceneModalHandlers(next: SceneModalHandlers): void {
  handlers = next;
}

export function getSceneModalState(): SceneModalState {
  return state;
}

export function subscribeSceneModal(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function openSceneModal(nav: SceneModalNav): void {
  publish({ open: true, seq: state.seq + 1, nav });
}

export function closeSceneModal(): void {
  if (!state.open) return;
  publish({ open: false, seq: state.seq, nav: EMPTY_NAV });
}

/** The detail arrived with a fuller title than the catalog row had. */
export function setSceneModalTitle(title: string): void {
  if (!state.open || !title || state.nav.title === title) return;
  publish({ ...state, nav: { ...state.nav, title } });
}

/**
 * Re-place the outside arrows after the hero size changes.
 *
 * The arrows are siblings of the modal, not children: `.modal` scrolls its
 * body and an absolutely positioned arrow would move with it. Fixed-position
 * coordinates are measured from the dialog every time.
 */
export function placeSceneModalNav(): void {
  const modal = document.querySelector<HTMLElement>(".sdr-scene-modal");
  const dialog = modal?.querySelector<HTMLElement>(".modal-dialog");
  const navs = document.querySelectorAll<HTMLElement>(".sdr-modal-nav");
  if (!modal || !dialog || navs.length < 2) return;

  const rect = dialog.getBoundingClientRect();
  const navWidth = navs[0]?.offsetWidth || 34;
  const navHeight = navs[0]?.offsetHeight || 56;
  const gap = 10;
  if (
    rect.left < navWidth + gap * 2 ||
    window.innerWidth - rect.right < navWidth + gap * 2
  ) {
    for (const nav of navs) nav.style.display = "none";
    return;
  }

  // Centre on the dialog. The hero used to anchor them, but its height and the
  // dialog's fade-in transform made the pairs sit high or low depending on
  // timing; the dialog's own box is stable while the body scrolls.
  const top = Math.max(
    8,
    Math.min(
      rect.top + rect.height / 2 - navHeight / 2,
      window.innerHeight - navHeight - 8
    )
  );

  for (const nav of navs) nav.style.display = "";
  const prev = navs[0] as HTMLElement;
  const next = navs[1] as HTMLElement;
  prev.style.top = `${Math.round(top)}px`;
  prev.style.left = `${Math.round(rect.left - navWidth - gap)}px`;
  next.style.top = `${Math.round(top)}px`;
  next.style.left = `${Math.round(rect.right + gap)}px`;
}

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return (
    element.tagName === "INPUT" ||
    element.tagName === "TEXTAREA" ||
    element.isContentEditable
  );
}

export function SceneModal(): unknown {
  const snapshot = React.useSyncExternalStore(
    subscribeSceneModal,
    getSceneModalState,
    getSceneModalState
  );
  const bodyHostRef = React.useRef<HTMLElement | null>(null);

  // Rebuild the body whenever a new scene opens (including navigation).
  React.useEffect(() => {
    if (!snapshot.open || !bodyHostRef.current) return;
    handlers?.mountBody(bodyHostRef.current);
    placeSceneModalNav();
  }, [snapshot.seq, snapshot.open]);

  // Backdrop click, wheel containment and arrow placement, rebound per open.
  // The element only exists after the modal has rendered, so each pass looks
  // it up rather than holding a ref across renders.
  React.useEffect(() => {
    if (!snapshot.open) return;
    const modal = document.querySelector<HTMLElement>(".sdr-scene-modal");
    const body = modal?.querySelector<HTMLElement>(".modal-body");
    if (!modal || !body) return;

    const unbindBackdrop = bindModalBackdropClose(modal, () =>
      handlers?.onClose()
    );
    guardScrollChain(modal);

    const replace = () => placeSceneModalNav();
    window.addEventListener("resize", replace);
    window.addEventListener("orientationchange", replace);
    // The dialog is translated during the fade-in, so the first measurement is
    // off; re-place when it settles. A ResizeObserver covers details/images
    // changing the dialog's height after that.
    const modalEl = document.querySelector<HTMLElement>(".sdr-scene-modal");
    const dialog = modalEl?.querySelector<HTMLElement>(".modal-dialog") ?? null;
    const settle = window.setTimeout(replace, 350);
    const onTransition = () => replace();
    modalEl?.addEventListener("transitionend", onTransition);
    const observer =
      dialog && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(replace)
        : null;
    observer?.observe(dialog as Element);

    // Swipe on the body navigates scenes; the carousel owns swipes that start
    // on its hero.
    let startX = 0;
    let startY = 0;
    let tracking = false;
    const onStart = (event: TouchEvent) => {
      tracking = false;
      if (event.touches.length !== 1) return;
      const target = event.target as Element | null;
      if (target?.closest?.("[data-sdr-carousel-hero]")) return;
      startX = event.touches[0]?.clientX ?? 0;
      startY = event.touches[0]?.clientY ?? 0;
      tracking = true;
    };
    const onEnd = (event: TouchEvent) => {
      if (!tracking) return;
      tracking = false;
      const touch = event.changedTouches?.[0];
      if (!touch) return;
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 2) return;
      if (dx > 0) handlers?.onPrev();
      else handlers?.onNext();
    };
    body.addEventListener("touchstart", onStart, { passive: true });
    body.addEventListener("touchend", onEnd, { passive: true });

    return () => {
      unbindBackdrop();
      window.removeEventListener("resize", replace);
      window.removeEventListener("orientationchange", replace);
      window.clearTimeout(settle);
      modalEl?.removeEventListener("transitionend", onTransition);
      observer?.disconnect();
      body.removeEventListener("touchstart", onStart);
      body.removeEventListener("touchend", onEnd);
    };
  }, [snapshot.open, snapshot.seq]);

  // Esc closes; arrows navigate. Bound once for the module's lifetime.
  React.useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (!state.open || isTypingTarget(event.target)) return;
      if (event.key === "Escape") {
        handlers?.onClose();
        return;
      }
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const selection = window.getSelection?.();
      if (selection && String(selection).length) return;
      const moved =
        event.key === "ArrowLeft" ? handlers?.onPrev() : handlers?.onNext();
      if (moved) event.preventDefault();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const showNav =
    snapshot.open && snapshot.nav.index >= 0 && snapshot.nav.count > 1;
  const canPrev = snapshot.nav.index > 0;
  const canNext =
    snapshot.nav.index >= 0 && snapshot.nav.index < snapshot.nav.count - 1;

  return (
    <>
      {showNav ? (
        <button
          type="button"
          className="sdr-modal-nav sdr-modal-nav-prev"
          title={t("modal.previousScene")}
          aria-label={t("modal.previousScene")}
          disabled={!canPrev}
          onClick={(event: { stopPropagation(): void }) => {
            event.stopPropagation();
            handlers?.onPrev();
          }}
        >
          {"❮"}
        </button>
      ) : null}
      {showNav ? (
        <button
          type="button"
          className="sdr-modal-nav sdr-modal-nav-next"
          title={t("modal.nextScene")}
          aria-label={t("modal.nextScene")}
          disabled={!canNext}
          onClick={(event: { stopPropagation(): void }) => {
            event.stopPropagation();
            handlers?.onNext();
          }}
        >
          {"❯"}
        </button>
      ) : null}

      <Modal
        show={snapshot.open}
        onHide={() => handlers?.onClose()}
        // The backdrop's job is decided by bindModalBackdropClose; letting
        // React-Bootstrap act as well would close on a drag.
        backdrop="static"
        keyboard={false}
        className="sdr-scene-modal"
        dialogClassName="sdr-scene-modal-dialog"
        size="lg"
        centered={false}
      >
        <ModalHeader>
          <ModalTitle>{snapshot.nav.title}</ModalTitle>
          <button
            type="button"
            className="close sdr-modal-close"
            aria-label={t("modal.close")}
            onClick={() => handlers?.onClose()}
          >
            <span aria-hidden="true">{"×"}</span>
          </button>
        </ModalHeader>
        <ModalBody className="sdr-modal-body">
          <div className="sdr-modal-body-host" ref={bodyHostRef} />
        </ModalBody>
        <ModalFooter>
          <SceneActions target={{ label: snapshot.nav.label }} />
        </ModalFooter>
      </Modal>
    </>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

export function mountSceneModal(): void {
  if (root) return;
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  const container = document.createElement("div");
  container.className = "sdr-modal-root";
  document.body.appendChild(container);
  root = client.createRoot(container);
  root.render(React.createElement(SceneModal, null));
}

export function unmountSceneModal(): void {
  root?.unmount();
  root = null;
  document.querySelector(".sdr-modal-root")?.remove();
}
