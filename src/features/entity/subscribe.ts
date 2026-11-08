/**
 * The subscription flag, on Stash's own pages.
 *
 * A subscription is a custom field on the performer or studio, so the only
 * surface it needs is a switch on the entity's own page and a mark on its
 * cards. Both are DOM work: Stash renders those pages itself and exposes no
 * slot for either, so the plugin finds the two places it knows — the
 * `name-icons` row beside the title and the `card-popovers` row under a card —
 * and puts a small React tree in each.
 *
 * **Drawn the way Stash and the mangaTools plugin draw theirs.** The switch is
 * one `minimal btn btn-secondary` button with the glyph centred — no padding,
 * margin or size of ours — dimmed while off and in the page's own colour while
 * on; the card mark is one `minimal btn btn-primary` button at the end of the
 * row, like the mark mangaTools puts on a gallery card. Anything else here is
 * a colour, and the colours are the only rules this plugin adds.
 *
 * **Nothing polls and nothing waits.** The state is one id lookup against
 * Stash's own GraphQL (see subscription-api.ts); the switch is drawn before
 * that answer arrives, using what this session last saw, and corrected when it
 * lands. A click flips the switch immediately and the write either confirms it
 * or puts it back. And because Stash's React tree redraws the rows this module
 * adds to, a MutationObserver re-places the same node before the browser
 * paints — the button never blinks out and back.
 */
import { t } from "@/lib/i18n";
import { Button, faRss, Icon } from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import {
  fetchFlag,
  fetchKeys,
  type SubscriptionKind,
  subscriptionKey,
  writeFlag,
} from "./subscription-api";

type EntityType = SubscriptionKind;

interface EntityRef {
  type: EntityType;
  id: string;
}

/** What this session last knew, so a page load starts with an answer. */
const CACHE_KEY = "sdr:subscribed";

/** `performer:12` for every entity the plugin knows to be subscribed. */
const subscribed = new Set<string>();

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
    const keys = JSON.parse(raw) as unknown;
    if (!Array.isArray(keys)) return;
    for (const key of keys) {
      if (typeof key === "string" && key) subscribed.add(key);
    }
  } catch {
    // No sessionStorage (private mode, or a value another version wrote): the
    // server is asked again and the switch starts off.
  }
}

function writeCache(): void {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify([...subscribed]));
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
 * The performer or studio a card is a card *of*, from the card's own class.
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

// ───────────────────────────── The switch ─────────────────────────────

/**
 * The toggle beside the title, built exactly as Stash builds the organized
 * button — the one it puts in the same row on a studio page: one `minimal`
 * button, one icon, and a class that says which state it is in. Everything
 * else is Stash's: the on colour, the hover chip that brings the glyph to full
 * brightness, focus. The only rule this plugin adds is the dimmed colour of
 * the off state, which is the organized button's own `.not-organized` rule
 * written for our class.
 */
function Switch(props: { on: boolean; onToggle(): void }): unknown {
  const title = props.on ? t("sub.switch.on") : t("sub.switch.off");
  return React.createElement(
    Button,
    {
      className: `minimal sdr-sub-switch${props.on ? " is-on" : " is-off"}`,
      variant: "secondary",
      title,
      "aria-label": title,
      "aria-pressed": props.on,
      onClick: (event: Event) => {
        event.preventDefault();
        // Stash's organized button is swapped for a spinner while it saves, so
        // it comes back unfocused. Ours stays mounted, and Bootstrap keeps the
        // focus ring and background on it until something else takes focus —
        // so it lets go itself, which is what the click looks like next door.
        (event.currentTarget as HTMLElement | null)?.blur();
        props.onToggle();
      },
    },
    React.createElement(Icon, { icon: faRss })
  );
}

let switchRoot: Root | null = null;
let switchNode: HTMLElement | null = null;
let switchFor = "";
/** What the mounted root was last drawn with, so a re-render is only done when it changes. */
let switchOn: boolean | null = null;

function clearSwitch(): void {
  switchRoot?.unmount();
  switchRoot = null;
  switchNode?.remove();
  switchNode = null;
  switchFor = "";
  switchOn = null;
}

/**
 * Keeps the switch directly after the first icon in `name-icons` — the heart.
 *
 * A node Stash's re-render dropped is put back as *the same* node, so the
 * React root on it survives and nothing is re-mounted: the button is not seen
 * to disappear, and whatever is focused inside it stays focused.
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

  const key = subscriptionKey(entity.type, entity.id);
  if (key !== switchFor) {
    clearSwitch();
    switchFor = key;
    switchNode = document.createElement("span");
    switchNode.className = "sdr-sub-slot";
    // A new page is a new question: ask Stash what this entity's flag is now.
    void refreshFlag(entity);
  }

  placeSwitch();

  const on = subscribed.has(key);
  if (!switchNode || on === switchOn) return;
  switchOn = on;
  const node = Switch({
    on,
    onToggle: () => {
      // The address is the truth at click time. Stash can have navigated while
      // this node was still the previous page's — the observer re-renders the
      // switch a frame later — and a write must never land on an entity the
      // reader is no longer looking at.
      const current = entityFromPath(window.location.pathname);
      if (!current) return;
      const currentKey = subscriptionKey(current.type, current.id);
      toggle(current, !subscribed.has(currentKey));
    },
  });
  if (switchRoot) switchRoot.render(node);
  else switchRoot = mount(switchNode, node);
}

// ──────────────────────────── The card mark ────────────────────────────

/** The mark on a subscribed card's popover row, drawn as mangaTools draws its own. */
function Mark(): unknown {
  return React.createElement(
    Button,
    {
      className: "minimal sdr-sub-mark",
      variant: "primary",
      title: t("sub.mark.title"),
      "aria-label": t("sub.mark.title"),
    },
    React.createElement(Icon, { icon: faRss })
  );
}

const MARK_CLASS = "sdr-sub-mark-slot";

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
  made: HTMLElement[] = []
): void {
  const node = document.createElement("span");
  node.className = MARK_CLASS;
  node.dataset.key = key;
  row.appendChild(node);
  const root = mount(node, Mark());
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
    if (subscribed.has(marker.node.dataset.key ?? "")) return true;
    dropMarker(marker);
    return false;
  });
}

/**
 * The mark on every subscribed card that has a popover row of its own.
 *
 * Worked per *card*, not per row: a card can carry more than one row (Stash's,
 * plus one of ours made before Stash drew its own), and the mark belongs in
 * exactly one of them — the first, which is the one Stash would have used.
 */
function drawMarkers(): void {
  pruneMarkers();
  if (!subscribed.size) return;

  const handled = new Set<Element>();
  const rows = document.querySelectorAll<HTMLElement>(".card-popovers");
  for (const row of rows) {
    const card = row.parentElement;
    if (!card || handled.has(card)) continue;
    handled.add(card);

    const entity = entityFromCard(card);
    if (!entity) continue;
    const key = subscriptionKey(entity.type, entity.id);
    if (!subscribed.has(key)) continue;

    const own = rowsOf(card);
    for (let i = 1; i < own.length; i++) {
      const stray = markIn(own[i] as HTMLElement);
      if (stray) removeMarker(stray);
    }

    const first = own[0];
    if (!first) continue;
    const existing = markIn(first);
    if (existing?.dataset.key === key) continue;
    if (existing) removeMarker(existing);
    addMark(first, key);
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
  if (!subscribed.size) return;
  const cards = document.querySelectorAll<HTMLElement>(
    ".performer-card, .studio-card, .tag-card"
  );
  for (const card of cards) {
    if (rowsOf(card).length) continue;
    const entity = entityFromCard(card);
    if (!entity) continue;
    const key = subscriptionKey(entity.type, entity.id);
    if (!subscribed.has(key)) continue;

    const rule = document.createElement("hr");
    const row = document.createElement("div");
    row.className = "btn-group card-popovers";
    card.append(rule, row);
    addMark(row, key, [rule, row]);
  }
}

// ─────────────────────────── The flag itself ───────────────────────────

/** Puts one answer on screen, everywhere it is asked for. */
function apply(key: string, on: boolean): void {
  if (on) subscribed.add(key);
  else subscribed.delete(key);
  writeCache();
  updateSwitch();
  drawMarkers();
}

function toggle(entity: EntityRef, next: boolean): void {
  const key = subscriptionKey(entity.type, entity.id);
  // The click lands now: the switch follows it, and the write either confirms
  // this or is answered by refreshFlag below.
  apply(key, next);

  const previous = writes.get(key) ?? Promise.resolve();
  const run = previous
    .then(() => writeFlag(entity.type, entity.id, next))
    .catch(() => refreshFlag(entity));
  writes.set(key, run);
  void run.then(() => {
    if (writes.get(key) === run) writes.delete(key);
  });
}

/** Asks Stash what one entity's flag is, and puts the answer on screen. */
async function refreshFlag(entity: EntityRef): Promise<void> {
  let on: boolean | null = null;
  try {
    on = await fetchFlag(entity.type, entity.id);
  } catch {
    // No answer is not an answer: leave what is on screen alone rather than
    // flipping a switch the server never disagreed with.
    return;
  }
  if (on === null) return;
  apply(subscriptionKey(entity.type, entity.id), on);
}

/**
 * The whole subscribed set, which is what the card marks are drawn from.
 *
 * Merged rather than replaced: an entity whose write is still on the wire was
 * answered by a query that started before the click, and letting its answer
 * win would put the click back on screen as though it had failed.
 */
async function refreshKeys(): Promise<void> {
  let keys: Set<string>;
  try {
    keys = await fetchKeys();
  } catch {
    return;
  }
  for (const key of Array.from(subscribed)) {
    if (!keys.has(key) && !writes.has(key)) subscribed.delete(key);
  }
  for (const key of keys) subscribed.add(key);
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
 * deadline as tight as the switch's.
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
 * a node Stash dropped has to be back for the button never to be seen missing;
 * a timer would show a gap. Everything below is idempotent, and a pass that
 * finds nothing to change writes nothing, so the observer it triggers settles
 * after one extra frame rather than looping.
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
  void refreshKeys();
}
