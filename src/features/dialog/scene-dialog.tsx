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
import { create } from "zustand";
import { t } from "@/lib/i18n";
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { sceneDialogBody, setSceneDialogBody } from "./dialog-state";
import { SceneActions } from "./actions/row";
import { SceneDialogBody } from "./body";
import { startsInHorizontalScroller } from "./scroll";

export interface SceneDialogNav {
  /** In the header, so it can update when the detail arrives. */
  title: string;
  /**
   * Whether a neighbouring page exists beyond the edge of this page. The
   * caller owns this fact; the dialog only draws the arrows.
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

const EMPTY_NAV: SceneDialogNav = { title: "" };

const useSceneDialogStore = create<SceneDialogState>(() => ({
  open: false,
  seq: 0,
  nav: EMPTY_NAV,
}));

let handlers: SceneDialogHandlers | null = null;

export function setSceneDialogHandlers(next: SceneDialogHandlers): void {
  handlers = next;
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
    if (useSceneDialogStore.getState().open) return;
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
  const state = useSceneDialogStore.getState();
  if (!state.open) rememberScrollbarWidth();
  useSceneDialogStore.setState({ open: true, seq: state.seq + 1, nav });
}

export function dismissSceneDialog(): void {
  const state = useSceneDialogStore.getState();
  if (!state.open) return;
  // The close is published first: the cleanup below waits on the host's own
  // class, and `state.open` is what tells it the dialog is really going away.
  useSceneDialogStore.setState({ open: false, seq: state.seq, nav: EMPTY_NAV });
  forgetScrollbarWidth();
}

/** The detail arrived with a fuller title than the catalog row had. */
export function setSceneDialogTitle(title: string): void {
  const { open, seq, nav } = useSceneDialogStore.getState();
  if (!open || !title || nav.title === title) return;
  useSceneDialogStore.setState({ open, seq, nav: { ...nav, title } });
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
 * The dialog's settled box, without the entrance translate.
 *
 * Bootstrap's fade starts `.modal-dialog` at `translateY(-50px)` and animates
 * it to none. `getBoundingClientRect` includes that transform, so measuring
 * the arrows against it would place them 50px high and then move them down as
 * the dialog settles. Removing the computed translation gives the box the
 * dialog will occupy once the entrance finishes.
 */
function settledBox(element: HTMLElement): {
  left: number;
  right: number;
  top: number;
  height: number;
} {
  const rect = element.getBoundingClientRect();
  const box = {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    height: rect.height,
  };
  const transform = window.getComputedStyle(element).transform;
  if (!transform || transform === "none") return box;
  const match = /^matrix(3d)?\((.+)\)$/.exec(transform);
  const body = match?.[2];
  if (!body) return box;
  const values = body.split(",").map(Number);
  if (values.some((value) => !Number.isFinite(value))) return box;
  const dx = match[1] ? values[12] : values[4];
  const dy = match[1] ? values[13] : values[5];
  return {
    left: box.left - (dx ?? 0),
    right: box.right - (dx ?? 0),
    top: box.top - (dy ?? 0),
    height: box.height,
  };
}

/**
 * Where the outside arrows go, or null when the dialog leaves no side room.
 * The buttons are React; this only returns the values it renders with.
 */
function measureSceneDialogNav(
  dialog: HTMLElement | null
): NavPlacement | null {
  if (!dialog) return null;

  const rect = settledBox(dialog);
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
    props.side === "prev"
      ? t("native.pagination.previous")
      : t("native.pagination.next");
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
  const snapshot = useSceneDialogStore();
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

  // Keep the outside arrows centred on the dialog. A ResizeObserver covers
  // the body changing height, and the window listeners cover the viewport.
  React.useEffect(() => {
    if (!snapshot.open) {
      setNavPlacement(null);
      return;
    }
    const dialog =
      sceneDialogBody()?.closest<HTMLElement>(".modal-dialog") ?? null;
    const measure = () => setNavPlacement(measureSceneDialogNav(dialog));
    measure();

    const observer =
      dialog && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(dialog as Element);
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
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
    // on its hero, and a sideways scroller owns its own. Whether a gesture
    // belongs to a scroller is checked once it has turned out to be a real
    // sideways swipe: on every tap it would only cost a layout read.
    let startX = 0;
    let startY = 0;
    let startTarget: Element | null = null;
    let tracking = false;
    const onStart = (event: TouchEvent) => {
      tracking = false;
      if (event.touches.length !== 1) return;
      const target = event.target as Element | null;
      if (target?.closest?.("[data-sdl-carousel-hero]")) return;
      startX = event.touches[0]?.clientX ?? 0;
      startY = event.touches[0]?.clientY ?? 0;
      startTarget = target;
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
      if (startsInHorizontalScroller(startTarget, body)) return;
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
      if (!useSceneDialogStore.getState().open || event.key !== "Escape") {
        return;
      }
      if (isTypingTarget(event.target)) return;
      if (document.querySelector(".Lightbox")) return;
      if (document.querySelector(".sdl-stacked-dialog")) return;
      handlers?.onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const canPrev = snapshot.nav.canPrev === true;
  const canNext = snapshot.nav.canNext === true;
  // A one-card page can still have a neighbouring page behind it; the caller
  // answers that with canPrev/canNext.
  const showNav = snapshot.open && (canPrev || canNext);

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
        <ModalHeader closeButton closeLabel={t("sdl.general.close")}>
          <ModalTitle>
            {/* One flex item of its own: the title's own box is what the
                truncation applies to. */}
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
          {/* Keyed per scene: the row's want/hide buttons start from the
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
