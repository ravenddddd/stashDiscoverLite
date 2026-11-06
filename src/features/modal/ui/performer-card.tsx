/**
 * The floating performer avatar card.
 *
 * Click a performer pill in the modal's details and the card pops above it;
 * clicking the card opens the performer's page on the source, and clicking
 * anywhere else (or scrolling the modal under it) dismisses it. The card is
 * fixed-positioned, so its position is measured from the pill once mounted.
 */
import { t } from "@/lib/i18n";
import { getReactDOMClient, hasReact, React } from "@/ui/react";

export interface PerformerProfile {
  age: string;
  country: string;
}

export interface PerformerCardInput {
  /** The pill it anchors to; the same pill toggles the card closed. */
  pill: HTMLElement;
  /** The performer's page on the source. */
  url: string;
  /** The box avatar, or "" to render the skeleton only. */
  image: string;
  performerId: string;
}

export interface PerformerCardHandlers {
  loadProfile(performerId: string): Promise<PerformerProfile>;
}

interface CardState {
  open: boolean;
  input: PerformerCardInput | null;
  profile: PerformerProfile | null;
  seq: number;
}

let handlers: PerformerCardHandlers | null = null;

export function setPerformerCardHandlers(next: PerformerCardHandlers): void {
  handlers = next;
}

let state: CardState = { open: false, input: null, profile: null, seq: 0 };
const listeners = new Set<() => void>();

function publish(next: Partial<CardState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export function getPerformerCardState(): CardState {
  return state;
}

export function subscribePerformerCard(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function closePerformerCard(): void {
  if (!state.open) return;
  publish({ open: false, input: null, profile: null });
}

/**
 * Opens the card for a pill, or closes it when that pill is already showing.
 * The profile is fetched by the caller's handler and backfilled.
 */
export function openPerformerCard(input: PerformerCardInput): void {
  if (state.open && state.input?.pill === input.pill) {
    closePerformerCard();
    return;
  }
  const seq = state.seq + 1;
  publish({ open: true, input, profile: null, seq });
  if (!handlers) return;
  handlers.loadProfile(input.performerId).then((profile) => {
    if (state.seq !== seq || !state.open || !profile) return;
    publish({ profile });
  });
}

function flagUrl(country: string): string {
  const code = String(country || "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 2);
  if (!code) return "";
  return `https://flagcdn.com/w40/${code.toLowerCase()}.png`;
}

export function PerformerCard(): unknown {
  const snapshot = React.useSyncExternalStore(
    subscribePerformerCard,
    getPerformerCardState,
    getPerformerCardState
  );
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = React.useState<{
    left: number;
    top: number;
  } | null>(null);
  const [imageLoaded, setImageLoaded] = React.useState(false);
  const [flagFailed, setFlagFailed] = React.useState(false);

  // A fresh card starts with a fresh skeleton.
  const seq = snapshot.seq;
  React.useEffect(() => {
    setPosition(null);
    setImageLoaded(false);
    setFlagFailed(false);
  }, [seq]);

  React.useEffect(() => {
    const input = snapshot.input;
    const card = cardRef.current;
    if (!snapshot.open || !input || !card) return;

    // Position above the pill, centered; flip below when there is no room.
    const rect = input.pill.getBoundingClientRect();
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const left = Math.max(
      8,
      Math.min(
        rect.left + rect.width / 2 - width / 2,
        window.innerWidth - width - 8
      )
    );
    let top = rect.top - height - 8;
    if (top < 8) top = rect.bottom + 8;
    if (top + height > window.innerHeight - 8) {
      top = Math.max(8, window.innerHeight - height - 8);
    }
    setPosition({ left, top });
  }, [snapshot.open, seq]);

  React.useEffect(() => {
    if (!snapshot.open) return;
    const dismissClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      // The click that opened the card is still in flight when this listener
      // is added; ignore anything inside the anchor or the card itself.
      if (target?.closest?.(".sdr-performer-card")) return;
      if (snapshot.input?.pill.contains(target)) return;
      closePerformerCard();
    };
    const dismissScroll = () => closePerformerCard();
    document.addEventListener("click", dismissClick);
    const modal = document.querySelector(".sdr-scene-modal .modal-body");
    // Focusing the card's link can scroll the body slightly on open; give that
    // a moment to settle before a scroll means "the user moved the modal".
    const timer = window.setTimeout(() => {
      modal?.addEventListener("scroll", dismissScroll);
    }, 250);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("click", dismissClick);
      modal?.removeEventListener("scroll", dismissScroll);
    };
  }, [snapshot.open]);

  if (!snapshot.open || !snapshot.input) return null;

  const profile = snapshot.profile;
  const country = String(profile?.country ?? "");
  const cc = country
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 2);

  return (
    <div
      ref={cardRef}
      className="sdr-performer-card"
      title={t("performerCard.open")}
      style={
        position
          ? { left: `${position.left}px`, top: `${position.top}px` }
          : { left: "0px", top: "0px", visibility: "hidden" }
      }
      onClick={(event: { stopPropagation(): void }) => {
        event.stopPropagation();
        window.open(snapshot.input?.url ?? "", "_blank", "noopener,noreferrer");
        closePerformerCard();
      }}
    >
      <div
        className={`sdr-perf-avatar-wrap${imageLoaded ? "" : " is-loading"}`}
      >
        {snapshot.input.image ? (
          <img
            className="sdr-perf-avatar"
            alt=""
            src={snapshot.input.image}
            onLoad={() => setImageLoaded(true)}
            onError={() => setImageLoaded(true)}
          />
        ) : null}
        <span
          className="sdr-perf-badge sdr-perf-age"
          style={profile?.age ? undefined : { display: "none" }}
        >
          {profile?.age ? t("performerCard.age", { age: profile.age }) : ""}
        </span>
        <span
          className="sdr-perf-badge sdr-perf-flag"
          style={cc ? undefined : { display: "none" }}
        >
          {cc && !flagFailed ? (
            <img
              src={flagUrl(country)}
              alt={cc}
              onError={() => setFlagFailed(true)}
            />
          ) : (
            cc
          )}
        </span>
      </div>
    </div>
  );
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

let root: Root | null = null;

export function mountPerformerCard(): void {
  if (root) return;
  const client = getReactDOMClient();
  if (!client || !hasReact()) return;
  const container = document.createElement("div");
  container.className = "sdr-performer-card-root";
  document.body.appendChild(container);
  root = client.createRoot(container);
  root.render(React.createElement(PerformerCard, null));
}

export function unmountPerformerCard(): void {
  root?.unmount();
  root = null;
  document.querySelector(".sdr-performer-card-root")?.remove();
}
