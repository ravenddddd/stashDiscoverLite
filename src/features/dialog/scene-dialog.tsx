/**
 * The scene dialog's frame, on Stash's own Bootstrap modal.
 *
 * React-Bootstrap supplies the structure Stash themes expect — the backdrop,
 * the scroll lock, the focus trap, the header/body/footer card colours, the
 * `.close` button — so the dialog follows the active theme, community themes
 * included, instead of carrying its own palette. What stays custom is what the
 * theme has no opinion about: the full-bleed image hero, the arrows outside the
 * dialog, and the gestures (Escape, swipe, a guarded backdrop click).
 *
 * The body is `SceneDialogBody` from `body.tsx`, rendered into the ModalBody
 * below; this module only owns the frame around it.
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
import { sceneDialogBody, setSceneDialogBody } from "./dialog-state";
import { SceneActions } from "./actions/row";
import { SceneDialogBody } from "./body";

export interface SceneDialogNav {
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

interface SceneDialogState {
  open: boolean;
  /** Bumped on every open/navigation so the body is rebuilt. */
  seq: number;
  nav: SceneDialogNav;
}

export interface SceneDialogHandlers {
  onClose(): void;
  /** Return true when the move happened (the key press is then consumed). */
  onPrev(): boolean;
  onNext(): boolean;
}

const EMPTY_NAV: SceneDialogNav = { index: -1, count: 0, title: "" };

let state: SceneDialogState = {
  open: false,
  seq: 0,
  nav: EMPTY_NAV,
};
let handlers: SceneDialogHandlers | null = null;
const listeners = new Set<() => void>();

function publish(next: SceneDialogState): void {
  state = next;
  for (const listener of listeners) listener();
}

export function setSceneDialogHandlers(next: SceneDialogHandlers): void {
  handlers = next;
}

export function getSceneDialogState(): SceneDialogState {
  return state;
}

export function subscribeSceneDialog(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The scrollbar width this page had before the dialog hid it.
 *
 * Bootstrap puts `modal-open` (overflow: hidden) on the body and pads it with
 * its own estimate, which is not the width a custom-themed scrollbar actually
 * takes; the difference is the sideways jolt on open and close. The padding is
 * applied from this measurement (`body.sdl-dialog-metrics`), which is exact.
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
  document.body.classList.add("sdl-dialog-metrics");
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
    document.body.classList.remove("sdl-dialog-metrics");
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

export function presentSceneDialog(nav: SceneDialogNav): void {
  // Only a closed page shows the scrollbar, so only then does the measurement
  // mean anything. Stepping to the next scene re-enters here with the dialog
  // already open, where the width reads 0 and would drop the reserved gutter —
  // the page behind the backdrop would jump sideways.
  if (!state.open) rememberScrollbarWidth();
  publish({ open: true, seq: state.seq + 1, nav });
}

export function dismissSceneDialog(): void {
  if (!state.open) return;
  // The close is published first: the cleanup below waits on the host's own
  // class, and `state.open` is what tells it the dialog is really going away.
  publish({ open: false, seq: state.seq, nav: EMPTY_NAV });
  forgetScrollbarWidth();
}

/** The detail arrived with a fuller title than the catalog row had. */
export function setSceneDialogTitle(title: string): void {
  if (!state.open || !title || state.nav.title === title) return;
  publish({ ...state, nav: { ...state.nav, title } });
}

/**
 * Re-place the outside arrows after the hero size changes.
 *
 * The arrows are siblings of the dialog, not children: `.modal` scrolls its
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
function measureSceneDialogNav(dialog: Element | null): NavPlacement | null {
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

/** One outside arrow, placed from the dialog's measured box. */
function NavArrow(props: {
  side: "prev" | "next";
  placement: NavPlacement | null;
  disabled: boolean;
  onStep(): void;
}): unknown {
  const label =
    props.side === "prev" ? t("dialog.previousScene") : t("dialog.nextScene");
  const style = props.placement
    ? {
        top: `${Math.round(props.placement.top)}px`,
        left: `${Math.round(
          props.side === "prev"
            ? props.placement.prevLeft
            : props.placement.nextLeft
        )}px`,
      }
    : { display: "none" as const };
  return (
    <Tip label={label}>
      <button
        type="button"
        className={`sdl-dialog-nav sdl-dialog-nav-${props.side}`}
        style={style}
        aria-label={label}
        disabled={props.disabled}
        onClick={(event: { stopPropagation(): void }) => {
          event.stopPropagation();
          props.onStep();
        }}
      >
        <span
          className={`sdl-chevron sdl-chevron-${props.side}`}
          aria-hidden="true"
        />
      </button>
    </Tip>
  );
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

export function SceneDialog(): unknown {
  const snapshot = React.useSyncExternalStore(
    subscribeSceneDialog,
    getSceneDialogState,
    getSceneDialogState
  );
  const [navPlacement, setNavPlacement] = React.useState<NavPlacement | null>(
    null
  );

  // A flipped scene starts at the top; the body is keyed by the sequence, so
  // the new content is already in place when this runs.
  React.useEffect(() => {
    if (!snapshot.open) return;
    const scroller = sceneDialogBody();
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
      sceneDialogBody()?.closest<HTMLElement>(".modal-dialog") ?? null;
    const frame = dialog?.closest<HTMLElement>(".sdl-scene-dialog") ?? null;
    const measure = () => setNavPlacement(measureSceneDialogNav(dialog));
    measure();

    const observer =
      dialog && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(dialog as Element);
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    const settle = window.setTimeout(measure, 350);
    frame?.addEventListener("transitionend", measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
      window.clearTimeout(settle);
      frame?.removeEventListener("transitionend", measure);
    };
  }, [snapshot.open, snapshot.seq]);

  // Swipe and arrow placement, rebound per open. The element only exists
  // after the dialog has rendered, so each pass looks it up rather than
  // holding a ref across renders.
  React.useEffect(() => {
    if (!snapshot.open) return;
    const body = sceneDialogBody();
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

  // Escape closes the dialog. Stash's lightbox stacks its own Escape on top,
  // and a plugin dialog stacked over this one owns the key while it is open;
  // a typing target (the search box) keeps the key for itself.
  React.useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (!state.open || event.key !== "Escape") return;
      if (isTypingTarget(event.target)) return;
      if (document.querySelector(".Lightbox")) return;
      if (document.querySelector(".sdl-stacked-dialog")) return;
      handlers?.onClose();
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
        <>
          <NavArrow
            side="prev"
            placement={navPlacement}
            disabled={!canPrev}
            onStep={() => handlers?.onPrev()}
          />
          <NavArrow
            side="next"
            placement={navPlacement}
            disabled={!canNext}
            onStep={() => handlers?.onNext()}
          />
        </>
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
        className="sdl-scene-dialog"
        dialogClassName="sdl-scene-dialog-frame"
        size="lg"
        centered={false}
      >
        <ModalHeader closeButton closeLabel={t("dialog.close")}>
          <ModalTitle>
            {snapshot.nav.upcoming ? (
              <Badge variant="secondary" className="mr-2 sdl-dialog-upcoming">
                {t("card.preview")}
              </Badge>
            ) : null}
            {/* One flex item of its own: the title's own box is what the
                truncation applies to, and the badge centres against it. */}
            <span className="sdl-dialog-title-text">{snapshot.nav.title}</span>
          </ModalTitle>
        </ModalHeader>
        {React.createElement(
          ModalBody,
          {
            className: "sdl-dialog-body",
            // The only way to hand React's element to the module-level
            // scroll helpers without looking it up by class per key press.
            ref: (element: HTMLDivElement | null) => {
              setSceneDialogBody(element);
            },
          },
          React.createElement(SceneDialogBody, { key: String(snapshot.seq) })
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

export function mountSceneDialog(): void {
  if (root) return;
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  const container = document.createElement("div");
  container.className = "sdl-dialog-root";
  document.body.appendChild(container);
  root = client.createRoot(container);
  root.render(React.createElement(SceneDialog, null));
}
