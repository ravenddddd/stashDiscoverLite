/**
 * The dialog's stepping range.
 *
 * The list belongs to the surface that rendered the cards, not to the frame:
 * every list registers its rows with `ui/scene-list/pager`, and the clicked
 * item names which of them it came from. What the dialog keeps is that
 * snapshot and, for each card, the decision kind the list had when the dialog
 * first saw it.
 *
 * A decision made while the dialog is open only removes the card from the grid
 * when the dialog closes, so stepping has to know which cards the list behind
 * no longer shows: a card whose kind differs from the recorded one was decided
 * during this dialog, and every decision takes the scene out of the view it
 * was opened under. A second press that lands back on the recorded kind —
 * clearing it in the normal view, say — is visible again.
 */
import type { DecisionKind as StoredDecisionKind } from "@/api/decisions";
import { decisionKindOf } from "@/stores/decisions";
import { pagerForList } from "@/ui/scene-list/pager";
import { type DialogItem } from "./dialog-state";

export type DecisionKind = StoredDecisionKind | null;

export interface NavEntry {
  item: DialogItem;
  /** The decision kind this card had the first time the dialog saw it. */
  kind: DecisionKind;
}

/** The source endpoint and scene id an item carries, empty when it names none. */
function identityOf(item: DialogItem): { endpoint: string; id: string } {
  const box = item.box as { endpoint?: unknown } | undefined;
  return {
    endpoint: String(item.endpoint ?? box?.endpoint ?? ""),
    id: String(item.scene?.id ?? ""),
  };
}

/** `<endpoint>:<scene id>` for an item, empty when it names no scene. */
export function itemKey(item: DialogItem): string {
  const { endpoint, id } = identityOf(item);
  return endpoint && id ? `${endpoint.toLowerCase()}:${id.toLowerCase()}` : "";
}

/** The decision kind an item carries now. */
export function itemKind(item: DialogItem): DecisionKind {
  const { endpoint, id } = identityOf(item);
  if (!endpoint || !id) return null;
  return decisionKindOf(endpoint, id);
}

/** The nearest visible card in one direction, skipping decided ones. */
export function nextVisibleEntry(
  from: number,
  delta: 1 | -1,
  list: readonly NavEntry[],
  kindNow: (item: DialogItem) => DecisionKind = itemKind
): NavEntry | null {
  for (let i = from + delta; i >= 0 && i < list.length; i += delta) {
    const entry = list[i];
    if (entry && kindNow(entry.item) === entry.kind) return entry;
  }
  return null;
}

/**
 * The cards of the list that launched the dialog, and the clicked one's place.
 *
 * First sighting of a card wins: a later collection happens after decisions
 * have been written, and would otherwise bless the new kind as the baseline.
 */
export function collectNav(
  item: DialogItem | undefined,
  seenKinds: Map<string, DecisionKind>
): { list: NavEntry[]; idx: number } {
  const registered = item ? pagerForList(item)?.items() : null;
  if (!registered?.length) return { list: [], idx: -1 };

  const key = item ? itemKey(item) : "";
  const list: NavEntry[] = [];
  let idx = -1;
  for (const entry of registered) {
    const candidate = entry as DialogItem;
    if (!candidate?.scene) continue;
    const entryKey = itemKey(candidate);
    if (entryKey && !seenKinds.has(entryKey)) {
      seenKinds.set(entryKey, itemKind(candidate));
    }
    if (candidate === item) idx = list.length;
    list.push({
      item: candidate,
      kind: entryKey ? (seenKinds.get(entryKey) ?? null) : itemKind(candidate),
    });
  }
  // An equal-but-not-identical item (a rebuilt row) still names its position.
  if (idx < 0 && key) idx = list.findIndex((e) => itemKey(e.item) === key);
  return { list, idx };
}
