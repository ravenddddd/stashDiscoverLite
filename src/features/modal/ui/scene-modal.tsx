/**
 * The scene modal's frame: overlay, panel, close button, scene navigation and
 * the body scroll container.
 *
 * The body's sections are still built by `main.ts` and mounted into the slot;
 * details are already React and live inside it. The frame owns the gestures
 * and keys the dialog needs: Esc/arrows, swipe, backdrop click (with the
 * press-drag guard), wheel containment and the outside arrow placement.
 */
import { bindOverlayClose, guardScrollChain } from "@/lib/overlay";
import { t } from "@/lib/i18n";
import { getReactDOMClient, hasReact, React } from "@/ui/react";

export interface SceneModalNav {
  index: number;
  count: number;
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

let state: SceneModalState = {
  open: false,
  seq: 0,
  nav: { index: -1, count: 0 },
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
  publish({ open: false, seq: state.seq, nav: { index: -1, count: 0 } });
}

/** Re-place the outside arrows after the cover size changes. */
export function placeSceneModalNav(): void {
  const overlay = document.querySelector<HTMLElement>(".sdr-modal-overlay");
  if (!overlay) return;
  const modal = overlay.querySelector<HTMLElement>(".sdr-modal");
  const navs = overlay.querySelectorAll<HTMLElement>(".sdr-modal-nav");
  if (!modal || navs.length < 2) return;

  const rect = modal.getBoundingClientRect();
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

  const hero = overlay.querySelector<HTMLElement>("[data-sdr-carousel-hero]");
  let top = rect.top + (hero ? hero.offsetHeight + 8 : 14);
  top = Math.min(top, window.innerHeight - navHeight - 12);
  top = Math.max(top, rect.top + 8);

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
  const overlayRef = React.useRef<HTMLDivElement | null>(null);
  const bodyRef = React.useRef<HTMLDivElement | null>(null);

  // Rebuild the body whenever a new scene opens (including navigation).
  React.useEffect(() => {
    if (!snapshot.open || !bodyRef.current) return;
    handlers?.mountBody(bodyRef.current);
    placeSceneModalNav();
  }, [snapshot.seq, snapshot.open]);

  // Backdrop, wheel containment and arrow placement, rebound per open.
  React.useEffect(() => {
    const overlay = overlayRef.current;
    if (!snapshot.open || !overlay) return;
    bindOverlayClose(overlay, () => handlers?.onClose());
    guardScrollChain(overlay);
    const replace = () => placeSceneModalNav();
    window.addEventListener("resize", replace);
    window.addEventListener("orientationchange", replace);
    return () => {
      window.removeEventListener("resize", replace);
      window.removeEventListener("orientationchange", replace);
    };
  }, [snapshot.open]);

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

  // Horizontal swipe on the body navigates scenes; the carousel owns swipes
  // that start on its hero.
  React.useEffect(() => {
    const body = bodyRef.current;
    if (!snapshot.open || !body) return;
    if (snapshot.nav.count < 2) return;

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
      body.removeEventListener("touchstart", onStart);
      body.removeEventListener("touchend", onEnd);
    };
  }, [snapshot.open, snapshot.seq, snapshot.nav.count]);

  if (!snapshot.open) return null;

  const showNav = snapshot.nav.index >= 0 && snapshot.nav.count > 1;
  const canPrev = snapshot.nav.index > 0;
  const canNext =
    snapshot.nav.index >= 0 && snapshot.nav.index < snapshot.nav.count - 1;

  return (
    <div className="sdr-modal-overlay" ref={overlayRef}>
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

      <div className="sdr-modal">
        <button
          type="button"
          className="sdr-modal-close"
          onClick={() => handlers?.onClose()}
          aria-label={t("modal.close")}
        >
          {"×"}
        </button>
        <div className="sdr-modal-body" ref={bodyRef} />
      </div>
    </div>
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
