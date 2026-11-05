/**
 * The tab's view state, as a decision over values rather than over `_state`.
 *
 * `computeResultViewState` answers "what should a finished load show?" and
 * `panelVariant` answers "which panel colour does that state get?". Both were
 * inline in `main.ts`; neither needs the DOM, the session object or i18n.
 */

export type PanelVariant = "loading" | "warn" | "danger" | "neutral";

/** Which panel treatment a view state gets. */
export function panelVariant(viewState: string): PanelVariant {
  if (viewState === "loading" || viewState === "idle") return "loading";
  if (
    viewState === "net-fail" ||
    viewState === "no-box" ||
    viewState === "no-ids"
  ) {
    return "warn";
  }
  if (viewState === "fatal") return "danger";
  return "neutral";
}

export interface BoxStatusLike {
  ok?: boolean;
  /** Why the source failed; carried through but not read here. */
  kind?: string;
}

/**
 * What a finished load should show: cards, a dead-source panel, or "nothing
 * to discover".
 *
 * Empty is only reported as a network failure when every queried source has a
 * recorded failure. A source with no status at all (still in flight, or never
 * queried) does not make the round dead — that would turn a slow source into
 * an error panel.
 */
export function computeResultViewState(input: {
  count: number;
  boxes: ReadonlyArray<{ endpoint: string }>;
  status: Record<string, BoxStatusLike | undefined>;
}): "content" | "net-fail" | "empty" {
  if (input.count > 0) return "content";
  if (input.boxes.length > 0) {
    const everyBoxFailed = input.boxes.every((box) => {
      const status = input.status[box.endpoint];
      return status !== undefined && !status.ok;
    });
    if (everyBoxFailed) return "net-fail";
  }
  return "empty";
}
