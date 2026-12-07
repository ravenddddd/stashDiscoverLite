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
import { t } from "@/lib/i18n";
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Badge,
  ModalTitle,
} from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { Tip } from "@/ui/tip";
import { sceneModalBody, setSceneModalBody } from "./body-element";
import { useCarousel } from "./carousel/state";
import { runSceneAction, SceneActions } from "./actions/actions";
import { SceneModalBody } from "./body";

export interface SceneModalNav {
  index: number;
  count: number;
  /** In the header, so it can update when the detail arrives. */
  title: string;
  /** The release date is still in the future: the header says so. */
  upcoming?: boolean;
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
 * applied from this measurement (`body.sdl-modal-metrics`), which is exact.
 */
function rememberScrollbarWidth(): void {
  const width = Math.max(
    0,
    window.innerWidth - document.documentElement.clientWidth
  );
  document.documentElement.style.setProperty(
    "--sdl-scrollbar-width",
    `${width}px`
  );
  document.body.classList.add("sdl-modal-metrics");
}

/**
 * Drop the bookkeeping once the dialog is gone, so the body is clean again.
 *
 * Not before: the host keeps `modal-open` (and the hidden scrollbar) until the
 * dialog's fade ends. Removing the padding at the click instead would widen
 * the page by the scrollbar for that moment, and the returning scrollbar would
 * narrow it again — a jolt on close. The two changes go together, when the
 * host takes its class off; a reopened dialog keeps the gutter.
 */
function forgetScrollbarWidth(): void {
  const drop = (): void => {
    if (state.open) return;
    document.body.classList.remove("sdl-modal-metrics");
    document.documentElement.style.removeProperty("--sdl-scrollbar-width");
  };
  if (!document.body.classList.contains("modal-open")) {
    drop();
    return;
  }
  const observer = new MutationObserver(() => {
    if (!document.body.classList.contains("modal-open")) {
      observer.disconnect();
      drop();
    }
  });
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ["class"],
  });
  // A dialog torn down without the host clearing the class must not keep the
  // gutter for good; a moment after closing it is gone either way.
  setTimeout(() => {
    observer.disconnect();
    drop();
  }, 1000);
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
  // The close is published first: the cleanup below waits on the host's own
  // class, and `state.open` is what tells it the dialog is really going away.
  publish({ open: false, seq: state.seq, nav: EMPTY_NAV });
  forgetScrollbarWidth();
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
function measureSceneModalNav(dialog: Element | null): NavPlacement | null {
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

/** The four arrow keys the shortcuts are built on. */
const ARROWS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

/**
 * The carousel step for a horizontal key.
 *
 * Strict mapping: the horizontal keys only ever move the images, so a scene
 * with a single image leaves them without a job — falling back to the scenes
 * would make the same key mean two things from one card to the next.
 */
function stepImage(direction: 1 | -1): void {
  const carousel = useCarousel.getState();
  const count = carousel.images.length;
  if (count < 2) return;
  carousel.select((carousel.index + direction + count) % count);
}

/** The element the dialog scrolls: the body, or the content around it. */
function scrollHost(): HTMLElement | null {
  const body = sceneModalBody();
  if (body && body.scrollHeight > body.clientHeight + 1) return body;
  const content = body?.closest<HTMLElement>(".modal-content") ?? null;
  return content && content.scrollHeight > content.clientHeight + 1
    ? content
    : null;
}

let scrollTarget: HTMLElement | null = null;
let scrollDirection = 0;
let scrollFrame = 0;

function stopScroll(): void {
  scrollDirection = 0;
  if (scrollFrame) cancelAnimationFrame(scrollFrame);
  scrollFrame = 0;
  scrollTarget = null;
}

/**
 * Hold-to-scroll: one glide while the key is down, not the browser's
 * press-by-press jump. A vertical key starts it; the key-up stops it.
 */
function beginScroll(direction: 1 | -1): void {
  const host = scrollHost();
  if (!host) return;
  stopScroll();
  scrollTarget = host;
  scrollDirection = direction;
  const step = (): void => {
    if (!scrollTarget?.isConnected || !scrollDirection) {
      stopScroll();
      return;
    }
    scrollTarget.scrollTop += scrollDirection * 8;
    const atEnd =
      scrollDirection > 0
        ? scrollTarget.scrollTop + scrollTarget.clientHeight >=
          scrollTarget.scrollHeight - 1
        : scrollTarget.scrollTop <= 0;
    if (atEnd) {
      stopScroll();
      return;
    }
    scrollFrame = requestAnimationFrame(step);
  };
  scrollFrame = requestAnimationFrame(step);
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
    const scroller = sceneModalBody();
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
    const dialog =
      sceneModalBody()?.closest<HTMLElement>(".modal-dialog") ?? null;
    const modal = dialog?.closest<HTMLElement>(".sdl-scene-modal") ?? null;
    const measure = () => setNavPlacement(measureSceneModalNav(dialog));
    measure();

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

  // Swipe and arrow placement, rebound per open. The element only exists
  // after the modal has rendered, so each pass looks it up rather than
  // holding a ref across renders.
  React.useEffect(() => {
    if (!snapshot.open) return;
    const body = sceneModalBody();
    if (!body) return;

    // Swipe on the body navigates scenes; the carousel owns swipes that start
    // on its hero.
    let startX = 0;
    let startY = 0;
    let tracking = false;
    const onStart = (event: TouchEvent) => {
      tracking = false;
      if (event.touches.length !== 1) return;
      const target = event.target as Element | null;
      if (target?.closest?.("[data-sdl-carousel-hero]")) return;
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
  }, [snapshot.open, snapshot.seq]);

  // The dialog's shortcuts, bound once for the module's lifetime:
  //   ←/→            the carousel's images (strictly — never the scenes)
  //   Ctrl/Shift + ←/→  the previous / next scene, page edges included
  //   ↑/↓            scroll the dialog, held down
  //   Ctrl/Shift + ↑/↓  want / ignore, one press, no confirmation
  //   Esc            close
  React.useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (!state.open || isTypingTarget(event.target)) return;
      // Stash's lightbox handles its own keys (Escape closes it); the dialog
      // must not close underneath it or step its carousel.
      if (document.querySelector(".Lightbox")) return;
      // A plugin dialog stacked over this one (the download picker) marks
      // itself; while it is on top, Escape closes it and the arrows and
      // Ctrl/Shift actions belong to it, not to the scene underneath.
      if (document.querySelector(".sdl-stacked-dialog")) return;
      if (event.key === "Escape") {
        handlers?.onClose();
        return;
      }
      if (!ARROWS.has(event.key)) return;
      const selection = window.getSelection?.();
      if (selection && String(selection).length) return;
      const modified = event.ctrlKey || event.shiftKey;
      if (modified) {
        event.preventDefault();
        if (event.repeat) return;
        if (event.key === "ArrowLeft") handlers?.onPrev();
        else if (event.key === "ArrowRight") handlers?.onNext();
        else if (event.key === "ArrowUp") runSceneAction("want");
        else runSceneAction("ignore");
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        if (!event.repeat) stepImage(event.key === "ArrowLeft" ? -1 : 1);
        return;
      }
      event.preventDefault();
      if (!event.repeat) beginScroll(event.key === "ArrowUp" ? -1 : 1);
    }
    function onKeyUp(event: KeyboardEvent): void {
      if (event.key === "ArrowUp" || event.key === "ArrowDown") stopScroll();
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", stopScroll);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", stopScroll);
      stopScroll();
    };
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
        <Tip label={t("modal.previousScene")}>
          <button
            type="button"
            className="sdl-modal-nav sdl-modal-nav-prev"
            style={
              navPlacement
                ? {
                    top: `${Math.round(navPlacement.top)}px`,
                    left: `${Math.round(navPlacement.prevLeft)}px`,
                  }
                : { display: "none" }
            }
            aria-label={t("modal.previousScene")}
            disabled={!canPrev}
            onClick={(event: { stopPropagation(): void }) => {
              event.stopPropagation();
              handlers?.onPrev();
            }}
          >
            <span className="sdl-chevron sdl-chevron-prev" aria-hidden="true" />
          </button>
        </Tip>
      ) : null}
      {showNav ? (
        <Tip label={t("modal.nextScene")}>
          <button
            type="button"
            className="sdl-modal-nav sdl-modal-nav-next"
            style={
              navPlacement
                ? {
                    top: `${Math.round(navPlacement.top)}px`,
                    left: `${Math.round(navPlacement.nextLeft)}px`,
                  }
                : { display: "none" }
            }
            aria-label={t("modal.nextScene")}
            disabled={!canNext}
            onClick={(event: { stopPropagation(): void }) => {
              event.stopPropagation();
              handlers?.onNext();
            }}
          >
            <span className="sdl-chevron sdl-chevron-next" aria-hidden="true" />
          </button>
        </Tip>
      ) : null}

      <Modal
        show={snapshot.open}
        onHide={() => {
          // Stash's lightbox answers Escape and its own backdrop itself while
          // it is up; the dialog must not close underneath it.
          if (document.querySelector(".Lightbox")) return;
          handlers?.onClose();
        }}
        // Clicking the backdrop closes, as React-Bootstrap does by default;
        // Esc is handled by the dialog's own shortcut handler below.
        backdrop
        keyboard={false}
        className="sdl-scene-modal"
        dialogClassName="sdl-scene-modal-dialog"
        size="lg"
        centered={false}
      >
        <ModalHeader closeButton closeLabel={t("modal.close")}>
          <ModalTitle>
            {snapshot.nav.upcoming ? (
              <Badge variant="secondary" className="mr-2 sdl-modal-upcoming">
                {t("card.preview")}
              </Badge>
            ) : null}
            {/* One flex item of its own: the title's own box is what the
                truncation applies to, and the badge centres against it. */}
            <span className="sdl-modal-title-text">{snapshot.nav.title}</span>
          </ModalTitle>
        </ModalHeader>
        {React.createElement(
          ModalBody,
          {
            className: "sdl-modal-body",
            // The only way to hand React's element to the module-level
            // scroll helpers without looking it up by class per key press.
            ref: (element: HTMLDivElement | null) => {
              setSceneModalBody(element);
            },
          },
          React.createElement(SceneModalBody, { key: String(snapshot.seq) })
        )}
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
  container.className = "sdl-modal-root";
  document.body.appendChild(container);
  root = client.createRoot(container);
  root.render(React.createElement(SceneModal, null));
}
