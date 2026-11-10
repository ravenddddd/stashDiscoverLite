/**
 * The subscribed/ignored state, on Stash's own pages.
 *
 * The state is one custom field on the performer, studio or tag, so the only
 * surface it needs is a pair of buttons on the entity's own page and a mark on
 * its cards. Both are DOM work: Stash renders those pages itself and exposes
 * no slot for either, so the plugin finds the two places it knows — the
 * `name-icons` row beside the title and the `card-popovers` row under a card —
 * and puts a small React tree in each.
 *
 * **Two buttons, one state.** With no state both are dimmed; pressing one
 * fills it and the other is not drawn at all, so "subscribed" and "ignored"
 * can never both look true. Pressing the filled one clears the state (back to
 * neither) — the same "click again to undo" the single switch had.
 *
 * **Drawn the way Stash draws its own.** A `minimal btn btn-secondary` button
 * with the glyph centred — no padding, margin or size of ours — dimmed while
 * inactive and in the page's own colour while active; the card mark is one
 * `minimal` button at the end of the row. Anything else here is a colour, and
 * the colours are the only rules this plugin adds.
 *
 * **Nothing polls and nothing waits.** The state is one id lookup against
 * Stash's own GraphQL (see entity-state-api.ts); the buttons are drawn before
 * that answer arrives, using what this session last saw, and corrected when it
 * lands. A click changes them immediately and the write either confirms it or
 * puts it back. And because Stash's React tree redraws the rows this module
 * adds to, a MutationObserver re-places the same node before the browser
 * paints — the buttons never blink out and back.
 */
import { t } from "@/lib/i18n";
import { Button, faEyeSlash, faRss, Icon } from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import {
  type EntityKind,
  type EntityState,
  entityStateKey,
  fetchState,
  fetchStates,
  writeState,
} from "./entity-state-api";

type EntityType = EntityKind;

interface EntityRef {
  type: EntityType;
  id: string;
}

/** What this session last knew, so a page load starts with an answer. */
const CACHE_KEY = "sdr:entityStates";

/** `performer:12` -> the state this session knows for that entity. */
const states = new Map<string, EntityState>();

/**
 * Writes still on the wire, per entity.
 *
 * Two clicks in a row must reach Stash in the order they were made, and a
 * failure has to be answered with the server's truth *after* the earlier
 * write has settled — otherwise a slow failed write undoes the click that
 * followed it.
 */
const writes = new Map<string, Promise<void>>();

function readCache(): void {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const pairs = JSON.parse(raw) as unknown;
    if (!Array.isArray(pairs)) return;
    for (const pair of pairs) {
      if (!Array.isArray(pair)) continue;
      const [key, state] = pair as [unknown, unknown];
      if (typeof key !== "string" || !key) continue;
      if (state === "subscribed" || state === "ignored") states.set(key, state);
    }
  } catch {
    // No sessionStorage (private mode, or a value another version wrote): the
    // server is asked again and the buttons start empty.
  }
}

function writeCache(): void {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify([...states]));
  } catch {
    // The cache is a head start, not the truth; losing it costs one round trip.
  }
}

/** The entity the address names, if the address names one. */
function entityFromPath(pathname: string): EntityRef | null {
  const match = /^\/(performers|studios|tags)\/(\d+)/.exec(pathname);
  if (!match) return null;
  const kinds: Record<string, EntityType> = {
    performers: "performer",
    studios: "studio",
    tags: "tag",
  };
  return {
    type: kinds[match[1] as string] as EntityType,
    id: match[2] as string,
  };
}

/**
 * The performer, studio or tag a card is a card *of*, from the card's own
 * class.
 *
 * Not "the first performer or studio link inside it", which is what this used
 * to be and what put the mark on scene cards: a scene card's performer count
 * opens a popover of performer links, and those are anchors in the card's
 * subtree. Stash gives each kind of card its own class (`performer-card`,
 * `studio-card`), so the question is asked of the card itself and a scene card
 * answers "no".
 */
function entityFromCard(card: Element): EntityRef | null {
  const type = card.classList.contains("performer-card")
    ? "performer"
    : card.classList.contains("studio-card")
      ? "studio"
      : card.classList.contains("tag-card")
        ? "tag"
        : null;
  if (!type) return null;
  const path =
    type === "performer"
      ? "/performers/"
      : type === "studio"
        ? "/studios/"
        : "/tags/";
  const anchor = card.querySelector<HTMLAnchorElement>(`a[href*="${path}"]`);
  if (!anchor) return null;
  const entity = entityFromPath(
    new URL(anchor.href, window.location.href).pathname
  );
  return entity?.type === type ? entity : null;
}

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

function mount(parent: Element, node: unknown): Root | null {
  const client = getReactDOMClient();
  if (!client || !hasReact()) return null;
  const root = client.createRoot(parent);
  root.render(node);
  return root;
}

// ───────────────────────────── The buttons ─────────────────────────────

/**
 * The pair beside the title, built exactly as Stash builds the organized
 * button — the one it puts in the same row on a studio page: `minimal`
 * buttons, one icon each, and a class that says which state each is in.
 * Everything else is Stash's: the on colour, the hover chip that brings the
 * glyph to full brightness, focus. The only rule this plugin adds is the
 * dimmed colour of the inactive state, which is the organized button's own
 * `.not-organized` rule written for our class.
 */
function StateButtons(props: {
  state: EntityState | null;
  onSet(next: EntityState | null): void;
}): unknown {
  const subscribed = props.state === "subscribed";
  const ignored = props.state === "ignored";

  const button = (
    icon: unknown,
    active: boolean,
    label: string,
    next: EntityState | null
  ): unknown =>
    React.createElement(
      Button,
      {
        className: `minimal sdr-state-btn${active ? " is-on" : " is-off"}`,
        variant: "secondary",
        title: label,
        "aria-label": label,
        "aria-pressed": active,
        onClick: (event: Event) => {
          event.preventDefault();
          // Stash's organized button is swapped for a spinner while it saves,
          // so it comes back unfocused. Ours stays mounted, and Bootstrap keeps
          // the focus ring and background on it until something else takes
          // focus — so it lets go itself, which is what the click looks like
          // next door.
          (event.currentTarget as HTMLElement | null)?.blur();
          props.onSet(next);
        },
      },
      React.createElement(Icon, { icon })
    );

  return React.createElement(
    React.Fragment,
    null,
    ignored
      ? null
      : button(
          faRss,
          subscribed,
          subscribed ? t("sub.state.subscribed") : t("sub.state.subscribe"),
          subscribed ? null : "subscribed"
        ),
    subscribed
      ? null
      : button(
          faEyeSlash,
          ignored,
          ignored ? t("sub.state.ignored") : t("sub.state.ignore"),
          ignored ? null : "ignored"
        )
  );
}

let switchRoot: Root | null = null;
let switchNode: HTMLElement | null = null;
let switchFor = "";
/** What the mounted root was last drawn with, so a re-render is only done when it changes. */
let switchDrawn: EntityState | null | undefined;

function clearSwitch(): void {
  switchRoot?.unmount();
  switchRoot = null;
  switchNode?.remove();
  switchNode = null;
  switchFor = "";
  switchDrawn = undefined;
}

/**
 * Keeps the buttons directly after the first icon in `name-icons` — the heart.
 *
 * A node Stash's re-render dropped is put back as *the same* node, so the
 * React root on it survives and nothing is re-mounted: the buttons are not
 * seen to disappear, and whatever is focused inside them stays focused.
 */
function placeSwitch(): void {
  const icons = document.querySelector(".name-icons");
  if (!icons || !switchNode) return;
  const first = icons.firstElementChild;
  if (switchNode.parentElement !== icons) {
    if (first) icons.insertBefore(switchNode, first.nextElementSibling);
    else icons.appendChild(switchNode);
    return;
  }
  if (
    first &&
    first !== switchNode &&
    first.nextElementSibling !== switchNode
  ) {
    icons.insertBefore(switchNode, first.nextElementSibling);
  }
}

function updateSwitch(): void {
  const entity = entityFromPath(window.location.pathname);
  if (!entity) {
    clearSwitch();
    return;
  }

  const key = entityStateKey(entity.type, entity.id);
  if (key !== switchFor) {
    clearSwitch();
    switchFor = key;
    switchNode = document.createElement("span");
    switchNode.className = "sdr-state-slot";
    // A new page is a new question: ask Stash what this entity's state is now.
    void refreshState(entity);
  }

  placeSwitch();

  const state = states.get(key) ?? null;
  if (!switchNode || state === switchDrawn) return;
  switchDrawn = state;
  const node = StateButtons({
    state,
    onSet: (next) => {
      // The address is the truth at click time. Stash can have navigated while
      // this node was still the previous page's — the observer re-renders the
      // buttons a frame later — and a write must never land on an entity the
      // reader is no longer looking at.
      const current = entityFromPath(window.location.pathname);
      if (!current) return;
      setEntityState(current, next);
    },
  });
  if (switchRoot) switchRoot.render(node);
  else switchRoot = mount(switchNode, node);
}

// ──────────────────────────── The card mark ────────────────────────────

/** The mark on a card whose entity has a state. */
function Mark(props: { state: EntityState }): unknown {
  const subscribed = props.state === "subscribed";
  const title = t(subscribed ? "sub.mark.subscribed" : "sub.mark.ignored");
  return React.createElement(
    Button,
    {
      className: `minimal sdr-state-mark${subscribed ? " is-subscribed" : " is-ignored"}`,
      variant: subscribed ? "primary" : "secondary",
      title,
      "aria-label": title,
    },
    React.createElement(Icon, { icon: subscribed ? faRss : faEyeSlash })
  );
}

const MARK_CLASS = "sdr-state-mark-slot";

interface Marker {
  node: HTMLElement;
  root: Root;
  /** Nodes this plugin made so the mark had somewhere to go: a rule and a row. */
  made: HTMLElement[];
}

let markers: Marker[] = [];

function markIn(row: Element): HTMLElement | null {
  for (const child of Array.from(row.children)) {
    if (child.classList.contains(MARK_CLASS)) return child as HTMLElement;
  }
  return null;
}

/** The popover rows that are this card's own children. */
function rowsOf(card: Element): HTMLElement[] {
  return Array.from(
    card.querySelectorAll<HTMLElement>(".card-popovers")
  ).filter((row) => row.parentElement === card);
}

function dropMarker(marker: Marker): void {
  marker.root.unmount();
  marker.node.remove();
  // What we made goes with the mark, but only once it is empty: React may have
  // moved the row's other contents around since.
  for (const made of marker.made) {
    if (!made.hasChildNodes()) made.remove();
  }
}

function removeMarker(node: HTMLElement): void {
  const index = markers.findIndex((marker) => marker.node === node);
  const marker = index >= 0 ? markers[index] : undefined;
  if (marker) {
    dropMarker(marker);
    markers.splice(index, 1);
  }
  node.remove();
}

function addMark(
  row: HTMLElement,
  key: string,
  state: EntityState,
  made: HTMLElement[] = []
): void {
  const node = document.createElement("span");
  node.className = MARK_CLASS;
  node.dataset.key = key;
  node.dataset.state = state;
  row.appendChild(node);
  const root = mount(node, Mark({ state }));
  if (root) {
    markers.push({ node, root, made });
    return;
  }
  // No React: the row we made has no reason to exist either.
  node.remove();
  for (const extra of made) extra.remove();
}

/** Drops the marks nothing on this page stands behind any more. */
function pruneMarkers(): void {
  markers = markers.filter((marker) => {
    if (marker.node.isConnected) return true;
    marker.root.unmount();
    return false;
  });
  markers = markers.filter((marker) => {
    if (states.has(marker.node.dataset.key ?? "")) return true;
    dropMarker(marker);
    return false;
  });
}

/**
 * The mark on every card whose entity has a state, in the card's own popover
 * row.
 *
 * Worked per *card*, not per row: a card can carry more than one row (Stash's,
 * plus one of ours made before Stash drew its own), and the mark belongs in
 * exactly one of them — the first, which is the one Stash would have used.
 */
function drawMarkers(): void {
  pruneMarkers();
  if (!states.size) return;

  const handled = new Set<Element>();
  const rows = document.querySelectorAll<HTMLElement>(".card-popovers");
  for (const row of rows) {
    const card = row.parentElement;
    if (!card || handled.has(card)) continue;
    handled.add(card);

    const entity = entityFromCard(card);
    if (!entity) continue;
    const key = entityStateKey(entity.type, entity.id);
    const state = states.get(key);
    if (!state) continue;

    const own = rowsOf(card);
    for (let i = 1; i < own.length; i++) {
      const stray = markIn(own[i] as HTMLElement);
      if (stray) removeMarker(stray);
    }

    const first = own[0];
    if (!first) continue;
    const existing = markIn(first);
    if (existing?.dataset.key === key && existing.dataset.state === state) {
      continue;
    }
    if (existing) removeMarker(existing);
    addMark(first, key, state);
  }
}

/**
 * The cards Stash gave no popover row at all.
 *
 * A performer with no scenes, images, tags or groups has no counts to show, so
 * there is no row on the card — and the mark would have nowhere to go. One is
 * made the way Stash makes its own, rule and all, and taken away with the mark
 * (see dropMarker).
 *
 * A separate pass, on its own clock: finding these means walking the page's
 * cards rather than their rows, which is too much to do on every frame. A card
 * that gains counts later gets a row from Stash; `drawMarkers` then owns it,
 * prunes the mark out of ours, and the row we made goes with it.
 */
function sweepCards(): void {
  if (!states.size) return;
  const cards = document.querySelectorAll<HTMLElement>(
    ".performer-card, .studio-card, .tag-card"
  );
  for (const card of cards) {
    if (rowsOf(card).length) continue;
    const entity = entityFromCard(card);
    if (!entity) continue;
    const key = entityStateKey(entity.type, entity.id);
    const state = states.get(key);
    if (!state) continue;

    const rule = document.createElement("hr");
    const row = document.createElement("div");
    row.className = "btn-group card-popovers";
    card.append(rule, row);
    addMark(row, key, state, [rule, row]);
  }
}

// ─────────────────────────── The state itself ───────────────────────────

/** Puts one answer on screen, everywhere it is asked for. */
function apply(key: string, state: EntityState | null): void {
  if (state) states.set(key, state);
  else states.delete(key);
  writeCache();
  updateSwitch();
  drawMarkers();
}

function setEntityState(entity: EntityRef, next: EntityState | null): void {
  const key = entityStateKey(entity.type, entity.id);
  // The click lands now: the buttons follow it, and the write either confirms
  // this or is answered by refreshState below.
  apply(key, next);

  const previous = writes.get(key) ?? Promise.resolve();
  const run = previous
    .then(() => writeState(entity.type, entity.id, next))
    .catch(() => refreshState(entity));
  writes.set(key, run);
  void run.then(() => {
    if (writes.get(key) === run) writes.delete(key);
  });
}

/** Asks Stash what one entity's state is, and puts the answer on screen. */
async function refreshState(entity: EntityRef): Promise<void> {
  let state: EntityState | null;
  try {
    state = await fetchState(entity.type, entity.id);
  } catch {
    // No answer is not an answer: leave what is on screen alone rather than
    // flipping a button the server never disagreed with.
    return;
  }
  apply(entityStateKey(entity.type, entity.id), state);
}

/**
 * Every entity with a state, which is what the card marks are drawn from.
 *
 * Merged rather than replaced: an entity whose write is still on the wire was
 * answered by a query that started before the click, and letting its answer
 * win would put the click back on screen as though it had failed.
 */
async function refreshStates(): Promise<void> {
  let found: Map<string, EntityState>;
  try {
    found = await fetchStates();
  } catch {
    return;
  }
  for (const key of Array.from(states.keys())) {
    if (!found.has(key) && !writes.has(key)) states.delete(key);
  }
  for (const [key, state] of found) states.set(key, state);
  writeCache();
  updateSwitch();
  drawMarkers();
}

// ───────────────────────────── Watching ─────────────────────────────

let frame: number | null = null;
let sweep: ReturnType<typeof setTimeout> | null = null;

/**
 * The card sweep, on its own clock.
 *
 * Throttled rather than debounced: a page that keeps mutating (a long grid
 * still filling in) would reset a debounce forever, and these marks have no
 * deadline as tight as the buttons'.
 */
function scheduleSweep(): void {
  if (sweep !== null) return;
  sweep = setTimeout(() => {
    sweep = null;
    sweepCards();
  }, 250);
}

function schedule(): void {
  if (frame !== null) return;
  frame = window.requestAnimationFrame(() => {
    frame = null;
    updateSwitch();
    drawMarkers();
    scheduleSweep();
  });
}

/**
 * Redraw once per frame, for as long as Stash is rewriting the document.
 *
 * One animation frame is the window before the browser paints, which is where
 * a node Stash dropped has to be back for the buttons never to be seen
 * missing; a timer would show a gap. Everything below is idempotent, and a
 * pass that finds nothing to change writes nothing, so the observer it
 * triggers settles after one extra frame rather than looping.
 */
function installObservers(): void {
  const target = document.body ?? document.documentElement;
  if (!target) return;
  const observer = new MutationObserver(schedule);
  observer.observe(target, { childList: true, subtree: true });
  window.addEventListener("popstate", schedule);
}

export function installSubscriptionUI(): void {
  if (typeof window === "undefined") return;
  readCache();
  updateSwitch();
  drawMarkers();
  sweepCards();
  installObservers();
  void refreshStates();
}
