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
 * **Two buttons, one state.** The pair itself is `entity-state-buttons.tsx`,
 * shared with the Discover entity page; this module only owns where it goes
 * and what a click writes.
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
import { LOCALE_CHANGED_EVENT, t } from "@/lib/i18n";
import { appUrl, discoverEntityPath } from "@/lib/url";
import { Button, faEyeSlash, faRss, Icon, iconSvg } from "@/native/stash";
import { callGQL } from "@/api/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import { EntityStateButtons } from "./entity-state-buttons";
import type { EntityKind, EntityState } from "./entity-state-api";
import { entityStateKey } from "./entity-state-api";
import {
  entityStateOf,
  knownEntityStates,
  loadCachedEntityStates,
  refreshEntityStates,
  refreshOne,
  setEntityState,
  subscribeEntityStates,
} from "./entity-state-store";

type EntityType = EntityKind;

interface EntityRef {
  type: EntityType;
  id: string;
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
    void refreshOne(entity.type, entity.id);
  }

  placeSwitch();

  const state = entityStateOf(entity.type, entity.id);
  if (!switchNode || state === switchDrawn) return;
  switchDrawn = state;
  const node = EntityStateButtons({
    state,
    onSet: (next) => {
      // The address is the truth at click time. Stash can have navigated while
      // this node was still the previous page's — the observer re-renders the
      // buttons a frame later — and a write must never land on an entity the
      // reader is no longer looking at.
      const current = entityFromPath(window.location.pathname);
      if (!current) return;
      setEntityState(current.type, current.id, next);
    },
  });
  if (switchRoot) switchRoot.render(node);
  else switchRoot = mount(switchNode, node);
}

// ────────────────────── The "open in Discover" button ──────────────────────

/**
 * The entity's links to its sources, so the button can name one.
 *
 * The Discover page is keyed by a box id, which is the same id the entity's
 * `stash_ids` carry; the first link is the address's own. Asked once per
 * entity page, like the state is.
 */
const sourceLinks = new Map<
  string,
  Array<{ endpoint: string; stash_id: string }>
>();

const LINK_QUERIES: Record<EntityType, string> = {
  performer:
    "query($id:ID!){findPerformer(id:$id){stash_ids{endpoint stash_id}}}",
  studio: "query($id:ID!){findStudio(id:$id){stash_ids{endpoint stash_id}}}",
  tag: "query($id:ID!){findTag(id:$id){stash_ids{endpoint stash_id}}}",
};

const LINK_FIELDS: Record<EntityType, string> = {
  performer: "findPerformer",
  studio: "findStudio",
  tag: "findTag",
};

async function refreshLinks(entity: EntityRef): Promise<void> {
  const key = entityStateKey(entity.type, entity.id);
  try {
    const data = await callGQL<
      Record<
        string,
        { stash_ids?: Array<{ endpoint?: string; stash_id?: string }> } | null
      >
    >(LINK_QUERIES[entity.type], { id: entity.id });
    const rows = (data?.[LINK_FIELDS[entity.type]]?.stash_ids ?? [])
      .filter((link) => link?.endpoint && link?.stash_id)
      .map((link) => ({
        endpoint: String(link.endpoint),
        stash_id: String(link.stash_id),
      }));
    sourceLinks.set(key, rows);
    updateDiscoverButton();
  } catch {
    // No answer is not an answer: the button simply does not appear.
  }
}

let discoverFor = "";
let discoverNode: HTMLElement | null = null;

/**
 * Puts the plugin's own button into Stash's action row.
 *
 * Stash draws an entity page's actions as `.details-edit` (edit, auto-tag,
 * delete); our page for the same entity belongs there, after them, in the
 * shape they use. A plain anchor: this node is its own React root, outside
 * Stash's router, and a link that reloads the page is the honest navigation
 * from here.
 *
 * Re-placed like the state buttons are — React replaces the row's children and
 * the same node is put back before the next paint.
 */
function updateDiscoverButton(): void {
  const entity = entityFromPath(window.location.pathname);
  if (!entity) {
    discoverNode?.remove();
    discoverNode = null;
    discoverFor = "";
    return;
  }

  const key = entityStateKey(entity.type, entity.id);
  if (key !== discoverFor) {
    discoverNode?.remove();
    discoverNode = null;
    discoverFor = key;
    if (!sourceLinks.has(key)) void refreshLinks(entity);
  }

  const links = sourceLinks.get(key) ?? [];
  const row = document.querySelector(".details-edit");
  const first = links[0];
  if (!row || !first) {
    discoverNode?.remove();
    return;
  }

  if (!discoverNode) {
    const link = document.createElement("a");
    link.className = "btn btn-secondary sdr-open-discover";
    const icon = iconSvg("faSatelliteDish");
    if (icon) {
      icon.classList.add("sdr-discover-icon");
      link.appendChild(icon);
    }
    const label = document.createElement("span");
    label.textContent = t("entity.openDiscover");
    link.appendChild(label);
    discoverNode = link;
  }

  const href = appUrl(
    discoverEntityPath(entity.type, first.stash_id, first.endpoint)
  );
  if (discoverNode.getAttribute("href") !== href) {
    discoverNode.setAttribute("href", href);
  }
  if (discoverNode.parentElement !== row) row.appendChild(discoverNode);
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
    if (knownEntityStates().has(marker.node.dataset.key ?? "")) return true;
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
  if (!knownEntityStates().size) return;

  const handled = new Set<Element>();
  const rows = document.querySelectorAll<HTMLElement>(".card-popovers");
  for (const row of rows) {
    const card = row.parentElement;
    if (!card || handled.has(card)) continue;
    handled.add(card);

    const entity = entityFromCard(card);
    if (!entity) continue;
    const key = entityStateKey(entity.type, entity.id);
    const state = entityStateOf(entity.type, entity.id);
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
  if (!knownEntityStates().size) return;
  const cards = document.querySelectorAll<HTMLElement>(
    ".performer-card, .studio-card, .tag-card"
  );
  for (const card of cards) {
    if (rowsOf(card).length) continue;
    const entity = entityFromCard(card);
    if (!entity) continue;
    const key = entityStateKey(entity.type, entity.id);
    const state = entityStateOf(entity.type, entity.id);
    if (!state) continue;

    const rule = document.createElement("hr");
    const row = document.createElement("div");
    row.className = "btn-group card-popovers";
    card.append(rule, row);
    addMark(row, key, state, [rule, row]);
  }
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
    updateDiscoverButton();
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

/**
 * Redraw after the interface language changes.
 *
 * The state buttons, the marks and the Discover link bake their words when
 * their roots mount. A direct load can paint them before Stash's app has
 * reported its language — the bridge only runs with the app — and nothing
 * else would ever re-render them, so the English first frame would stay.
 * The bridge fires this event on mount and on a language change.
 */
function redrawForLocale(): void {
  switchDrawn = undefined;
  for (const marker of markers) dropMarker(marker);
  markers = [];
  discoverNode?.remove();
  discoverNode = null;
  discoverFor = "";
  schedule();
}

export function installSubscriptionUI(): void {
  if (typeof window === "undefined") return;
  loadCachedEntityStates();
  // One store, several surfaces: a write from any of them repaints the
  // buttons and the card marks here.
  subscribeEntityStates(() => {
    updateSwitch();
    drawMarkers();
  });
  window.addEventListener(LOCALE_CHANGED_EVENT, redrawForLocale);
  updateSwitch();
  drawMarkers();
  sweepCards();
  installObservers();
  void refreshEntityStates();
}
