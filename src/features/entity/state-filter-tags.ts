/**
 * The state criterion's filter chips, worded the way the rest of the plugin
 * words the field.
 *
 * Stash labels a custom-field chip with the raw key — "plugin.stashDiscoverLite
 * .state (custom field) is subscribed" in a list, and the same sentence without
 * the marker on the pills inside the "custom fields" card. Everything else
 * about a chip is right: its ✗ removes the criterion, its click opens the
 * editor. So only the text is replaced, wherever Stash drew it: the list's row,
 * the edit-filters dialog's row, and the card's own pills.
 *
 * **Text in, text out.** The chip says which field, which modifier and which
 * values; the modifier word is already Stash's own (localized, and right in
 * every language), so the rewrite keeps it and translates only what this plugin
 * owns — the field's name and the two values. That is what lets one function
 * word a chip it was not told about in advance, which is the case for the card's
 * pills: their working copy is the dialog's, not the filter's.
 *
 * In the DOM rather than through a criterion override: Stash builds its tag row
 * before this plugin is mounted, in a component that owns the filter, so an
 * override attached during our render could not change the chip already built
 * in that pass. A layout effect runs after Stash has written it and before the
 * browser paints.
 */
import { t, tn } from "@/lib/i18n";
import { STATE_FIELD } from "./entity-state-api";
import type { StateSelection } from "./state-filter-model";

/** Every chip Stash draws, in every row that carries criteria. */
const TAG_SELECTOR = ".filter-tags .tag-item";

/**
 * Set on a chip this plugin has worded, holding the wording it put there.
 *
 * The marker is what lets a later pass recognise the chip again: after the
 * rewrite its text no longer opens with the raw key. Holding the label rather
 * than being an empty flag is what makes it safe when React reuses a chip
 * element for another criterion — the text is rewritten and the attribute no
 * longer matches, so the chip is treated as whatever it now is.
 */
const TAG_MARK = "data-sdl-state";

/** What a value reads as: the same two words the buttons and marks use. */
export function stateValueLabel(value: unknown): string {
  return t(
    String(value) === "subscribed" ? "sub.state.subscribe" : "sub.state.ignore"
  );
}

/**
 * The field's sentence for a selection: the one the injected chip and the
 * Discover performer filter's chip both draw.
 *
 * The heading and the two values are this plugin's own words; the modifier
 * words are Stash's, so they read the same as the sidebar's other sections
 * and follow the reader's locale.
 */
export function stateSelectionLabel(selection: StateSelection): string {
  const heading = t("sdl.filter.state");
  const names = (values: string[]): string =>
    values.map(stateValueLabel).join(", ");

  if (selection.modifier === "any") {
    return `${heading} ${tn("criterion_modifier.not_null")}`;
  }
  if (selection.modifier === "none") {
    return `${heading} ${tn("criterion_modifier.is_null")}`;
  }

  const parts: string[] = [];
  if (selection.included.length) {
    parts.push(
      `${tn("criterion_modifier.equals")} ${names(selection.included)}`
    );
  }
  if (selection.excluded.length) {
    parts.push(
      `${tn("criterion_modifier.not_equals")} ${names(selection.excluded)}`
    );
  }
  return parts.length ? `${heading} ${parts.join(", ")}` : "";
}

/** The text node Stash puts a chip's label in: its first child, ahead of the ✗. */
function tagText(tag: Element): CharacterData | null {
  const first = tag.firstChild;
  return first && first.nodeType === 3 ? (first as CharacterData) : null;
}

/**
 * The chip's label in this plugin's words, or null when the text is not this
 * field's.
 *
 * The shape Stash writes is "field [marker] modifier values", with the spaces
 * the locale's format string chooses — Chinese runs them together, so nothing
 * here may depend on a space after the field name. The "(custom field)" marker
 * is dropped when present; it is Stash's explanation of the key, and the key is
 * exactly what is being removed.
 */
function worded(raw: string): string | null {
  if (!raw.toLowerCase().startsWith(STATE_FIELD.toLowerCase())) return null;

  let rest = raw.slice(STATE_FIELD.length).trim();
  rest = rest.replace(/^\([^)]*\)\s*/, "");
  if (!rest) return null;

  // The values are the raw codes; give them their words, and the space the raw
  // text may not have — a Chinese format string writes "是ignored".
  rest = rest.replace(
    /subscribed|ignored/gi,
    (match: string, offset: number, whole: string) => {
      const label = stateValueLabel(match);
      const before = whole.charAt(offset - 1);
      return before && !/\s/.test(before) ? ` ${label}` : label;
    }
  );

  return `${t("sdl.filter.state")} ${rest}`.trim();
}

/**
 * Is this chip one of ours — worded by this plugin, or still showing the raw
 * key?
 *
 * Exported for the dialog card, which has to tell Stash's chip for this field
 * from every other criterion's: its own chip takes that one's place.
 */
export function isStateChip(tag: Element): boolean {
  const text = tagText(tag);
  if (!text) return false;
  const value = String(text.nodeValue ?? "").trim();
  const stamped = tag.getAttribute(TAG_MARK);
  if (stamped && stamped.trim() === value) return true;
  if (value.toLowerCase().startsWith(STATE_FIELD.toLowerCase())) return true;
  // A chip whose label already came from the criterion's own wording (see
  // state-filter-words) has neither the raw key nor this plugin's marker — its
  // first word is this field's heading, which no other criterion uses.
  return value.toLowerCase().startsWith(t("sdl.filter.state").toLowerCase());
}

/**
 * Re-words every chip that describes this field, in every row on the page.
 *
 * Both ways of recognising one are needed, and the second is not a fallback for
 * an absent mark — it is what a **reused** chip looks like. Stash re-renders
 * its rows in place, so a chip this plugin worded a moment ago can be handed a
 * new label: React rewrites the text and leaves the mark behind, now holding
 * the old wording. Treating that as "not ours" left the chip raw until the next
 * page load.
 */
export function relabelStateTags(): void {
  const tags = document.querySelectorAll<HTMLElement>(TAG_SELECTOR);
  for (const tag of tags) {
    const text = tagText(tag);
    if (!text) continue;

    const value = String(text.nodeValue ?? "").trim();
    const stamped = tag.getAttribute(TAG_MARK);
    if (stamped && stamped.trim() === value) continue;

    const label = worded(value);
    if (label === null) continue;
    text.nodeValue = label;
    tag.setAttribute(TAG_MARK, label);
  }
}
