/**
 * The state card in Stash's "edit filters" dialog.
 *
 * Stash has no slot to put a field's editor in: the dialog draws a card per
 * criterion option, and the card's editor is chosen by `instanceof` against
 * Stash's own classes, none of which a plugin can reach. What it does offer is
 * the option list itself — a module-level array the dialog reads its cards
 * from — and an editor fallback: a criterion with `options` and an array value
 * renders Stash's `OptionListFilter`, which draws nothing when there are no
 * options.
 *
 * So the card is two halves that do not fight the dialog:
 *
 * 1. A criterion option of our own, whose criterion is a plain object that is
 *    deliberately empty, so Stash's card and an empty editor area exist without
 *    the criterion ever entering the filter.
 * 2. Our picker, mounted into that card's body in Stash's own `SelectableFilter`
 *    row markup. Its value lives here, not in the dialog.
 *
 * **The chip is ours, and it is the link.** The dialog's own chip for this
 * field reports the dialog's working copy, which a plugin cannot read or write;
 * a chip that cannot be edited from the card and whose ✗ the card never hears
 * is worse than no chip. So Stash's chip for this field is hidden while the
 * dialog is open and one of ours is drawn in its place, reflecting the card:
 * choosing a row makes it appear and deleting it clears the card. On Apply the
 * card's selection is merged into the filter Stash committed — Cancel leaves
 * it unused — so the chip is a view of the card, not a second source of truth.
 *
 * The type written to the URL stays `custom_fields`, like the sidebar writes:
 * a stored type Stash does not know would fail to resolve on the next load and
 * the filter would vanish without a word.
 */
import { t } from "@/lib/i18n";
import { iconSvg } from "@/native/stash";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import {
  EMPTY_SELECTION,
  type ListFilterModel,
  readStateSelection,
  sameSelection,
  STATE_VALUES,
  type StateSelection,
  toggleStatusValue,
} from "@/features/filter/state/model";
import {
  isStateChip,
  relabelStateTags,
  stateSelectionLabel,
  stateValueIcon,
  stateValueLabel,
} from "@/features/filter/state/tags";
import {
  ValuedSelectedItem,
  ValuedUnselectedItem,
} from "@/native/components/List/Filters/SelectableFilter";
import { publishedListFilter } from "./patches";

/** The option's type. Not what reaches the URL — see the module note. */
export const STATE_CRITERION_TYPE = "sdl_state";

/**
 * The card's title, and the string the dialog's search matches it by.
 *
 * Stash titles a card with `intl.formatMessage({ id: option.messageID })`, and
 * formats a missing id as the id itself — so the title *is* this string, in
 * the reader's language, and the dialog's search box matches it the moment it
 * is typed. The one word is re-read on every registration, because the list
 * renders after a language change and this is the only place the option is
 * reachable.
 */
function cardTitle(): string {
  return t("sdl.filter.state");
}

const CARD_SLOT_CLASS = "sdl-state-card-slot";
const CHIP_CLASS = "sdl-state-chip";

/** The criterion object Stash's dialog is handed. */
interface StateCriterion {
  criterionOption: { type: string; messageID: string };
  modifier: string;
  value: string[];
  modifierCriterionOption(): {
    options: string[];
    modifierOptions: string[];
  };
  getId(): string;
  isValid(): boolean;
  clone(): StateCriterion;
  getLabel(): string;
  toQueryParams(): Record<string, unknown>;
  applyToCriterionInput(): void;
  applyToSavedCriterion(): void;
  setFromSavedCriterion(): void;
  fromDecodedParams(): void;
}

function makeStateCriterion(): StateCriterion {
  return {
    criterionOption: { type: STATE_CRITERION_TYPE, messageID: cardTitle() },
    modifier: "",
    value: [],
    // An empty option list is the point: the fallback editor draws nothing,
    // and the card's body is ours to fill.
    modifierCriterionOption: () => ({ options: [], modifierOptions: [] }),
    getId: () => STATE_CRITERION_TYPE,
    // The dialog drops an invalid criterion from the filter on Apply; this one
    // is never meant to reach it.
    isValid: () => false,
    clone(): StateCriterion {
      return { ...this, value: this.value.slice() };
    },
    getLabel: () => "",
    toQueryParams: () => ({ type: "custom_fields", value: [] }),
    applyToCriterionInput: () => undefined,
    applyToSavedCriterion: () => undefined,
    setFromSavedCriterion: () => undefined,
    fromDecodedParams: () => undefined,
  };
}

/**
 * Puts the option into the list's criterion table, once.
 *
 * The table is Stash's module-level array per list mode — the same object the
 * dialog reads and `makeCriterion` looks a type up in — so it outlives any one
 * list and is asked, rather than flagged, for whether the option is already in
 * it.
 */
export function registerStateCriterionOption(filter: ListFilterModel): void {
  const options = filter?.options?.criterionOptions;
  if (!Array.isArray(options)) return;

  const existing = options.find((one) => one.type === STATE_CRITERION_TYPE);
  if (existing) {
    // A language change re-renders the list, and the title is the search
    // term: keep both in the language on screen. Touching the option only
    // when the word changed keeps a plain render from rewriting Stash's table.
    const title = cardTitle();
    if (existing.messageID !== title) existing.messageID = title;
    return;
  }
  options.push({
    type: STATE_CRITERION_TYPE,
    messageID: cardTitle(),
    makeCriterion: () => makeStateCriterion(),
  });
}

/**
 * What the card holds — one value for the whole dialog, because there is one
 * card and one chip. A store rather than React state so the chip (a DOM node
 * our own code builds) and the card can both write it.
 */
let selection: StateSelection = EMPTY_SELECTION;
const selectionListeners = new Set<() => void>();

function subscribeSelection(listener: () => void): () => void {
  selectionListeners.add(listener);
  return () => {
    selectionListeners.delete(listener);
  };
}

function selectionSnapshot(): StateSelection {
  return selection;
}

/** The one way the card's value changes; the chip follows it. */
function setCardSelection(next: StateSelection): void {
  if (sameSelection(selection, next)) return;
  selection = next;
  for (const listener of selectionListeners) listener();
  syncChip();
}

/**
 * What Apply left behind, and who performs the merge.
 *
 * The merge is not done here: writing the URL needs the router's history, and
 * this module mounts a React root on a dialog node, outside Stash's router. The
 * sidebar section has it and registers a handler; this module only decides
 * *when* — after the click has been committed, in a task of its own, so the
 * model read then is the one Apply committed rather than the one the click saw.
 * Merging against the older model writes a filter that is neither the committed
 * one nor the one in hand, and Stash's URL reconciliation cannot tell that from
 * a correction: it rewrites the URL, and the two writers can go on correcting
 * each other.
 */
type ApplyHandler = (model: ListFilterModel, selection: StateSelection) => void;

let applyRequested: StateSelection | null = null;
let applyModel: ListFilterModel | null = null;
let applyHandler: ApplyHandler | null = null;

/** The sidebar section registers the merge here, with its history. */
export function setApplyHandler(handler: ApplyHandler | null): void {
  applyHandler = handler;
}

/**
 * Runs the merge once the list has rendered the filter Apply committed.
 *
 * The wait is on the *published model's identity*, polled for a short while:
 * Apply commits a deep copy, so the model the list renders afterwards is a new
 * object, and a merge that runs against the object from before that render
 * drops every other criterion the dialog set — the tag the user added goes with
 * it. A single task is not enough to know React has committed; the poll is
 * bounded so a commit that never changes the model (only this field was
 * touched) still merges.
 */
function flushApply(): void {
  const pending = applyRequested;
  const base = applyModel;
  if (!pending) return;

  let attempts = 0;
  const tick = (): void => {
    const model = publishedListFilter();
    const settled = !base || (model && model !== base);
    if (!settled && attempts < 20) {
      attempts += 1;
      window.setTimeout(tick, 10);
      return;
    }

    applyRequested = null;
    applyModel = null;
    if (!model || !applyHandler) return;
    if (sameSelection(readStateSelection(model), pending)) return;
    applyHandler(model, pending);
  };
  tick();
}

/**
 * The card: the two values, a chosen one first, in Stash's own
 * `SelectableFilter` markup. Include-only: an empty set is no filter.
 */
function StateCard(): unknown {
  const current = React.useSyncExternalStore(
    subscribeSelection,
    selectionSnapshot
  );

  const included = STATE_VALUES.filter((value) => current.includes(value));
  const rest = STATE_VALUES.filter((value) => !current.includes(value));
  const toggle = (value: string): void =>
    setCardSelection(toggleStatusValue(current, value));

  return (
    <div className="sdl-state-card">
      <div className="selectable-filter">
        <ul>
          {included.map((value) => (
            <ValuedSelectedItem
              key={"in-" + value}
              label={stateValueLabel(value)}
              leading={stateValueIcon(value)}
              onClick={() => toggle(value)}
            />
          ))}
          {rest.map((value) => (
            <ValuedUnselectedItem
              key={value}
              label={stateValueLabel(value)}
              leading={stateValueIcon(value)}
              onClick={() => toggle(value)}
            />
          ))}
        </ul>
      </div>
    </div>
  );
}

interface MountedCard {
  node: HTMLElement;
  root: { render(node: unknown): void; unmount(): void };
}

let card: MountedCard | null = null;

/**
 * The plugin's mark beside the card's title, the same glyph the sidebar's
 * section wears.
 *
 * Stash's header draws a chevron and the title; the mark is ours, so it is put
 * back on every pass — React replaces the header's children when it re-renders,
 * and an observer pass is what notices.
 */
function markCardHeader(cardElement: Element): void {
  const holder = cardElement.querySelector(".filter-item-header .mr-auto");
  if (!holder || holder.querySelector(".sdl-plugin-mark")) return;

  const icon = iconSvg("faSatelliteDish");
  if (!icon) return;
  icon.classList.add("sdl-plugin-mark");
  holder.appendChild(icon);
}

function mountCard(cardElement: Element, initial: StateSelection): void {
  const body = cardElement.querySelector(".card-body");
  const client = getReactDOMClient();
  if (!body || !client || !hasReact()) return;
  if (body.querySelector(`.${CARD_SLOT_CLASS}`)) return;

  const node = document.createElement("div");
  node.className = CARD_SLOT_CLASS;
  body.appendChild(node);

  selection = initial;
  const root = client.createRoot(node);
  root.render(React.createElement(StateCard, null));
  card = { node, root };
}

function dropCard(): void {
  card?.root.unmount();
  card?.node.remove();
  card = null;
  selection = EMPTY_SELECTION;
}

function buildChip(label: string): HTMLElement {
  const chip = document.createElement("span");
  chip.className = `tag-item badge badge-secondary ${CHIP_CLASS}`;

  const text = document.createElement("span");
  text.className = "sdl-state-chip-label";
  text.textContent = label;

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "btn btn-secondary";
  remove.setAttribute("aria-label", t("sdl.filter.state.clear"));
  remove.title = t("sdl.filter.state.clear");
  const cross = iconSvg("faTimes");
  if (cross) {
    // A bare SVG has no size of its own (the tab's icon gets one from its
    // class); inside Stash's badge it would draw at the replaced-element
    // default and be clipped away.
    cross.classList.add("sdl-chip-cross");
    remove.appendChild(cross);
  }
  remove.addEventListener("click", (event: Event) => {
    event.stopPropagation();
    // The chip is a view of the card: removing it clears the card, and Apply
    // then leaves nothing to merge for this field.
    setCardSelection(EMPTY_SELECTION);
  });

  chip.append(text, remove);
  return chip;
}

/** The dialog's own tag row, or one of ours when it has no criteria to show. */
function chipRow(dialog: Element): HTMLElement {
  const rows = dialog.querySelectorAll<HTMLElement>(".filter-tags");
  for (const row of rows) {
    if (!row.closest(".criterion-list")) return row;
  }

  const row = document.createElement("div");
  row.className =
    "d-flex justify-content-center mb-2 wrap-tags filter-tags sdl-state-tags-row";
  const content =
    dialog.querySelector(".dialog-content") ??
    dialog.querySelector(".modal-body") ??
    dialog;
  content.appendChild(row);
  return row;
}

/**
 * Keeps the dialog's chip row saying what the card says.
 *
 * Stash's own chip for this field is hidden: it reports the dialog's working
 * copy, which the card cannot change and whose removal the card would never
 * hear — two chips for one field, disagreeing, is worse than one that is a view
 * of the card.
 */
function syncChip(): void {
  const dialog = document.querySelector(".edit-filter-dialog");
  if (!dialog) return;

  for (const tag of dialog.querySelectorAll<HTMLElement>(".tag-item")) {
    if (tag.classList.contains(CHIP_CLASS)) continue;
    if (isStateChip(tag)) tag.style.display = "none";
  }

  const label = stateSelectionLabel(selection);
  let chip = dialog.querySelector<HTMLElement>(`.${CHIP_CLASS}`);

  if (!label) {
    chip?.remove();
    return;
  }
  if (!chip) {
    chip = buildChip(label);
    const row = chipRow(dialog);
    // Stash draws its own tags first and the clear-all button last; ours
    // belongs with the tags, not after the button.
    const clearAll = row.querySelector(".clear-all-button");
    if (clearAll && clearAll.parentElement === row) {
      row.insertBefore(chip, clearAll);
    } else {
      row.appendChild(chip);
    }
    return;
  }
  const text = chip.querySelector(".sdl-state-chip-label");
  if (text && text.textContent !== label) text.textContent = label;
}

function onDocumentClick(event: Event): void {
  const target = event.target as Element | null;
  if (!target || typeof target.closest !== "function") return;
  if (!target.closest(".edit-filter-dialog")) return;

  // Stash's clear-all empties the dialog's working copy, which this plugin's
  // value is not part of — so it would leave our chip standing while every
  // other criterion went. Clearing all means clearing this one too.
  if (target.closest(".clear-all-button")) {
    setCardSelection(EMPTY_SELECTION);
    return;
  }

  if (!target.closest(".modal-footer button.btn-primary")) return;

  // Apply, as Stash draws it: the dialog's one primary footer button. The
  // selection is taken here, while the card is still mounted; the merge runs
  // from the sidebar section on the render Apply causes.
  if (card) {
    // The merge waits for the list to render the filter Apply committed; see
    // flushApply for why that is a poll and not a single task.
    applyRequested = selection;
    applyModel = publishedListFilter();
    window.setTimeout(flushApply, 0);
  }
}

function scan(): void {
  const dialog = document.querySelector(".edit-filter-dialog");
  if (!dialog) {
    // Closed: the card, the working copy and its chip go with it. An Apply left
    // its selection in applyRequested for the section to merge.
    dropCard();
    return;
  }

  const cardElement = dialog.querySelector(
    `.criterion-list [data-type="${STATE_CRITERION_TYPE}"]`
  );
  if (!cardElement) {
    dropCard();
    return;
  }

  // Stash's own card reports the dialog's working copy, which this plugin
  // cannot read — but its text says which values, so it is worded from the
  // text itself.
  relabelStateTags(dialog);
  markCardHeader(cardElement);
  // React can replace the card body's children when the card is expanded or
  // collapsed; a slot it dropped is mounted again rather than left unfilled.
  if (card && !card.node.isConnected) dropCard();
  if (!card) mountCard(cardElement, currentSelection());
  syncChip();
}

/** The applied selection, which is what a freshly opened card starts from. */
function currentSelection(): StateSelection {
  const filter = publishedListFilter();
  return filter ? readStateSelection(filter) : EMPTY_SELECTION;
}

let observer: MutationObserver | null = null;
let scanTimer: number | null = null;

/** One scan per task, however many mutations landed in it. */
function scheduleScan(): void {
  if (scanTimer !== null) return;
  scanTimer = window.setTimeout(() => {
    scanTimer = null;
    scan();
  }, 0);
}

export function installEditFilterCard(): void {
  if (typeof window === "undefined" || observer) return;
  document.addEventListener("click", onDocumentClick, true);
  observer = new MutationObserver(scheduleScan);
  observer.observe(document.body ?? document.documentElement, {
    childList: true,
    subtree: true,
  });
}
