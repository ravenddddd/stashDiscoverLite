/**
 * The plugin's UI on Stash's own entity pages.
 *
 * Stash draws a performer, studio or tag page itself and gives the plugin no
 * slot for anything it wants to place beside the entity, so the module finds
 * the places it knows and keeps a node in each while Stash re-renders:
 *
 * - the `name-icons` row beside the title carries the state's two buttons, but
 *   only when the entity has a source link;
 * - the `card-popovers` row under a card carries the state's mark;
 * - the `details-edit` action row carries the link to the plugin's page for
 *   the same entity.
 *
 * **Content is elsewhere.** The buttons are `state/buttons.tsx`; the module
 * owns where they go and what a click writes. A second field's controls are
 * another group of calls in `schedule`, not another mechanism.
 *
 * **Drawn the way Stash draws its own.** A `minimal btn btn-secondary` button
 * with the glyph centred — no padding, margin or size of ours — dimmed while
 * inactive and in the page's own colour while active; the card mark is one
 * `minimal` button at the end of the row; the action link wears the buttons'
 * own `btn btn-secondary`. Anything else here is a colour, and the colours are
 * the only rules this plugin adds.
 *
 * **Nothing polls and nothing waits.** The state is one id lookup against
 * Stash's own GraphQL (see state/api.ts); the buttons are drawn before that
 * answer arrives, using what this session last saw, and corrected when it
 * lands. A click changes them immediately and the write either confirms it or
 * puts it back. The state buttons and the Discover link share one request for
 * the entity's source links per page. And because Stash's React tree redraws
 * the rows this module adds to, a
 * MutationObserver re-places the same nodes before the browser paints — the
 * buttons never blink out and back.
 */
import { callGQL } from "@/api/stash";
import { LOCALE_CHANGED_EVENT, t } from "@/lib/i18n";
import { appUrl, discoverEntityPath } from "@/lib/url";
import { Button, faEyeSlash, faRss, Icon, iconSvg } from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import type { EntityKind, EntityState } from "./state/api";
import { entityStateKey } from "./state/api";
import { EntityStateButtons } from "./state/buttons";
import {
  entityStateOf,
  knownEntityStates,
  refreshEntityStates,
  refreshOne,
  setEntityState,
  subscribeEntityStates,
} from "./state/store";

interface EntityRef {
  type: EntityKind;
  id: string;
}

const PATH_KIND: Record<string, EntityKind> = {
  performers: "performer",
  studios: "studio",
  tags: "tag",
};

/** The entity the address names, if the address names one. */
function entityFromPath(pathname: string): EntityRef | null {
  const match = /^\/(performers|studios|tags)\/(\d+)/.exec(pathname);
  if (!match) return null;
  const type = PATH_KIND[match[1] as string];
  if (!type) return null;
  return { type, id: match[2] as string };
}

const KIND_PATH: Record<EntityKind, string> = {
  performer: "/performers/",
  studio: "/studios/",
  tag: "/tags/",
};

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
  const anchor = card.querySelector<HTMLAnchorElement>(
    `a[href*="${KIND_PATH[type]}"]`
  );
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

function updateSwitch(entity: EntityRef | null): void {
  if (!entity) {
    clearSwitch();
    return;
  }
  ensureSourceLinks(entity);
  // Only a linked entity can enter the subscription feed or be followed by
  // Sync, so an entity without a source link has nothing to set here.
  if (!(sourceLinks.get(entityStateKey(entity.type, entity.id)) ?? []).length) {
    clearSwitch();
    return;
  }

  const key = entityStateKey(entity.type, entity.id);
  if (key !== switchFor) {
    clearSwitch();
    switchFor = key;
    switchNode = document.createElement("span");
    switchNode.className = "sdl-state-slot";
    // A new page is a new question: ask Stash what this entity's state is now.
    void refreshOne(entity.type, entity.id);
  }

  placeSwitch();

  const state = entityStateOf(entity.type, entity.id);
  if (!switchNode || state === switchDrawn) return;
  switchDrawn = state;
  const node = React.createElement(EntityStateButtons, {
    state,
    onSet: (next: EntityState | null) => {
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

/** The mark on a card whose entity has a state. */
function Mark(props: { state: EntityState }): unknown {
  const subscribed = props.state === "subscribed";
  const title = t(
    subscribed ? "sdl.subscription.subscribed" : "sdl.subscription.ignored"
  );
  return React.createElement(
    Button,
    {
      className: `minimal sdl-state-mark${subscribed ? " is-subscribed" : " is-ignored"}`,
      variant: subscribed ? "primary" : "secondary",
      title,
      "aria-label": title,
    },
    React.createElement(Icon, { icon: subscribed ? faRss : faEyeSlash })
  );
}

const MARK_CLASS = "sdl-state-mark-slot";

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
    return;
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
  const root = mount(node, React.createElement(Mark, { state }));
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
  const known = knownEntityStates();
  markers = markers.filter((marker) => {
    if (!marker.node.isConnected) {
      marker.root.unmount();
      return false;
    }
    if (known.has(marker.node.dataset.key ?? "")) return true;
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

/**
 * The entity's links to its sources, so the button can name one.
 *
 * The Discover page is keyed by a box id, which is the same id the entity's
 * `stash_ids` carry; the first link is the address's own. Asked once per
 * entity page.
 */
const sourceLinks = new Map<
  string,
  Array<{ endpoint: string; stash_id: string }>
>();

/** Source-link requests in flight, so both callers share one query. */
const linksLoading = new Set<string>();

function ensureSourceLinks(entity: EntityRef): void {
  const key = entityStateKey(entity.type, entity.id);
  if (sourceLinks.has(key) || linksLoading.has(key)) return;
  linksLoading.add(key);
  void refreshLinks(entity).finally(() => linksLoading.delete(key));
}

const LINK_QUERIES: Record<EntityKind, string> = {
  performer:
    "query($id:ID!){findPerformer(id:$id){stash_ids{endpoint stash_id}}}",
  studio: "query($id:ID!){findStudio(id:$id){stash_ids{endpoint stash_id}}}",
  tag: "query($id:ID!){findTag(id:$id){stash_ids{endpoint stash_id}}}",
};

const LINK_FIELDS: Record<EntityKind, string> = {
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
    // The answer may arrive after the reader navigated on; ask the address
    // again rather than trusting the one this query was made for.
    const current = entityFromPath(window.location.pathname);
    updateDiscoverLink(current);
    updateSwitch(current);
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
function updateDiscoverLink(entity: EntityRef | null): void {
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
    ensureSourceLinks(entity);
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
    link.className = "btn btn-secondary sdl-open-discover";
    const icon = iconSvg("faSatelliteDish");
    if (icon) {
      icon.classList.add("sdl-discover-icon");
      link.appendChild(icon);
    }
    const label = document.createElement("span");
    label.textContent = t("sdl.entities.link.openDiscover");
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

/** Drops the link, so the next pass draws it in the current language. */
function resetDiscoverLink(): void {
  discoverNode?.remove();
  discoverNode = null;
  discoverFor = "";
}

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
    // One answer to "which entity is this page" per frame, shared by the
    // surfaces that each place something beside it.
    const entity = entityFromPath(window.location.pathname);
    updateSwitch(entity);
    updateDiscoverLink(entity);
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
  resetDiscoverLink();
  schedule();
}

let installed = false;

export function installNativePages(): void {
  if (typeof window === "undefined" || installed) return;
  installed = true;
  // One store, several surfaces: a write from any of them repaints the
  // buttons and the card marks on the next frame, with any DOM mutations in
  // the same turn — not synchronously inside the click.
  subscribeEntityStates(schedule);
  window.addEventListener(LOCALE_CHANGED_EVENT, redrawForLocale);
  updateSwitch(entityFromPath(window.location.pathname));
  drawMarkers();
  sweepCards();
  installObservers();
  void refreshEntityStates();
}
