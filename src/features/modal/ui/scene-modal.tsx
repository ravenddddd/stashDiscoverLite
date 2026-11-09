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
import { SceneModalBody } from "./body";

export interface SceneModalNav {
  index: number;
  count: number;
  /** In the header, so it can update when the detail arrives. */
  title: string;
  /**
   * Whether a neighbouring page exists beyond the edge of this one. The
   * caller answers; the dialog only knows the cards it collected.
   */
  canPrev?: boolean;
  canNext?: boolean;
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
}

const EMPTY_NAV: SceneModalNav = { index: -1, count: 0, title: "" };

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

/**
 * The scrollbar width this page had before the modal hid it.
 *
 * Bootstrap puts `modal-open` (overflow: hidden) on the body and pads it with
 * its own estimate, which is not the width a custom-themed scrollbar actually
 * takes; the difference is the sideways jolt on open and close. The padding is
 * applied from this measurement (`body.sdr-modal-metrics`), which is exact.
 */
function rememberScrollbarWidth(): void {
  const width = Math.max(
    0,
    window.innerWidth - document.documentElement.clientWidth
  );
  document.documentElement.style.setProperty(
    "--sdr-scrollbar-width",
    `${width}px`
  );
  document.body.classList.add("sdr-modal-metrics");
}

export function openSceneModal(nav: SceneModalNav): void {
  // Only a closed page shows the scrollbar, so only then does the measurement
  // mean anything. Stepping to the next scene re-enters here with the dialog
  // already open, where the width reads 0 and would drop the reserved gutter —
  // the page behind the backdrop would jump sideways.
  if (!state.open) rememberScrollbarWidth();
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
interface NavPlacement {
  top: number;
  prevLeft: number;
  nextLeft: number;
}

/**
 * Where the outside arrows go, or null when the dialog leaves no side room.
 * The buttons are React; this only returns the values it renders with.
 */
function measureSceneModalNav(): NavPlacement | null {
  const dialog = document.querySelector<HTMLElement>(
    ".sdr-scene-modal .modal-dialog"
  );
  if (!dialog) return null;

  const rect = dialog.getBoundingClientRect();
  const navWidth = 44;
  const navHeight = 44;
  const gap = 10;
  if (
    rect.left < navWidth + gap * 2 ||
    window.innerWidth - rect.right < navWidth + gap * 2
  ) {
    return null;
  }

  // Centre on the dialog; its box is stable while the body scrolls.
  const top = Math.max(
    8,
    Math.min(
      rect.top + rect.height / 2 - navHeight / 2,
      window.innerHeight - navHeight - 8
    )
  );
  return {
    top,
    prevLeft: rect.left - navWidth - gap,
    nextLeft: rect.right + gap,
  };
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
  const [navPlacement, setNavPlacement] = React.useState<NavPlacement | null>(
    null
  );

  // A flipped scene starts at the top; the body is keyed by the sequence, so
  // the new content is already in place when this runs.
  React.useEffect(() => {
    if (!snapshot.open) return;
    const scroller = document.querySelector<HTMLElement>(
      ".sdr-scene-modal .modal-body"
    );
    if (scroller) scroller.scrollTop = 0;
  }, [snapshot.seq, snapshot.open]);

  // Keep the outside arrows centred on the dialog. The dialog is translated
  // during the fade-in, so measure again when it settles; a ResizeObserver
  // covers the body changing height after that.
  React.useEffect(() => {
    if (!snapshot.open) {
      setNavPlacement(null);
      return;
    }
    const measure = () => setNavPlacement(measureSceneModalNav());
    measure();

    const modal = document.querySelector<HTMLElement>(".sdr-scene-modal");
    const dialog = modal?.querySelector<HTMLElement>(".modal-dialog") ?? null;
    const observer =
      dialog && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(dialog as Element);
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    const settle = window.setTimeout(measure, 350);
    modal?.addEventListener("transitionend", measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
      window.clearTimeout(settle);
      modal?.removeEventListener("transitionend", measure);
    };
  }, [snapshot.open, snapshot.seq]);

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
  const canPrev = snapshot.nav.index > 0 || snapshot.nav.canPrev === true;
  const canNext =
    (snapshot.nav.index >= 0 && snapshot.nav.index < snapshot.nav.count - 1) ||
    snapshot.nav.canNext === true;

  return (
    <>
      {showNav ? (
        <button
          type="button"
          className="sdr-modal-nav sdr-modal-nav-prev"
          style={
            navPlacement
              ? {
                  top: `${Math.round(navPlacement.top)}px`,
                  left: `${Math.round(navPlacement.prevLeft)}px`,
                }
              : { display: "none" }
          }
          title={t("modal.previousScene")}
          aria-label={t("modal.previousScene")}
          disabled={!canPrev}
          onClick={(event: { stopPropagation(): void }) => {
            event.stopPropagation();
            handlers?.onPrev();
          }}
        >
          <span className="sdr-chevron sdr-chevron-prev" aria-hidden="true" />
        </button>
      ) : null}
      {showNav ? (
        <button
          type="button"
          className="sdr-modal-nav sdr-modal-nav-next"
          style={
            navPlacement
              ? {
                  top: `${Math.round(navPlacement.top)}px`,
                  left: `${Math.round(navPlacement.nextLeft)}px`,
                }
              : { display: "none" }
          }
          title={t("modal.nextScene")}
          aria-label={t("modal.nextScene")}
          disabled={!canNext}
          onClick={(event: { stopPropagation(): void }) => {
            event.stopPropagation();
            handlers?.onNext();
          }}
        >
          <span className="sdr-chevron sdr-chevron-next" aria-hidden="true" />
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
        <ModalHeader closeButton closeLabel={t("modal.close")}>
          <ModalTitle>{snapshot.nav.title}</ModalTitle>
        </ModalHeader>
        <ModalBody className="sdr-modal-body">
          <SceneModalBody key={String(snapshot.seq)} />
        </ModalBody>
        <ModalFooter>
          {/* Keyed per scene: the row's want/ignore buttons start from the
              scene they are looking at, so moving to the next one re-reads
              both decisions instead of carrying the previous scene's. */}
          <SceneActions key={String(snapshot.seq)} />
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
