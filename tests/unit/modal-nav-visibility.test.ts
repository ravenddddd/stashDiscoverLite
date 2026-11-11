// @vitest-environment jsdom
/**
 * Stepping through the scene dialog after a decision.
 *
 * The dialog's navigation is a snapshot taken at open, and a decision only
 * removes the card from the grid when the dialog closes. Each entry therefore
 * records the decision kind its card had when the dialog first saw it; a card
 * whose kind differs now was decided during this dialog and is out of the
 * view, so a step must skip it. A second press that lands back on the
 * recorded kind (clearing it in the normal view) is visible again.
 */
import { describe, expect, it } from "vitest";
import { nextVisibleEntry } from "@/features/modal/controller";

type Kind = "wanted" | "ignored" | null;

function entry(id: string, kind: Kind) {
  return {
    item: { endpoint: "https://box.test/graphql", scene: { id } },
    el: {} as Element,
    kind,
  };
}

function listOf(...entries: Array<ReturnType<typeof entry>>) {
  return entries;
}

describe("nextVisibleEntry", () => {
  it("skips a card decided during the dialog", () => {
    const list = listOf(entry("a", null), entry("b", null), entry("c", null));
    const kinds: Record<string, Kind> = { a: null, b: "wanted", c: null };
    const kindNow = (item: { scene?: { id?: string | number } }) =>
      kinds[String(item.scene?.id)] ?? null;

    // From a (the decided one is b): next is c, previous of c is a.
    expect(nextVisibleEntry(0, 1, list, kindNow)?.item.scene?.id).toBe("c");
    expect(nextVisibleEntry(2, -1, list, kindNow)?.item.scene?.id).toBe("a");
  });

  it("brings a card back when its kind returns to the recorded one", () => {
    const list = listOf(entry("a", null), entry("b", null), entry("c", null));
    // b was wanted and the reader pressed again: it is normal again.
    const kinds: Record<string, Kind> = { a: null, b: null, c: null };
    const kindNow = (item: { scene?: { id?: string | number } }) =>
      kinds[String(item.scene?.id)] ?? null;
    expect(nextVisibleEntry(0, 1, list, kindNow)?.item.scene?.id).toBe("b");
  });

  it("skips a card that moved to the other kind", () => {
    // In the ignored view a wanted card is not shown; the recorded kind is
    // ignored (it was visible when opened).
    const list = listOf(entry("a", "ignored"), entry("b", "ignored"));
    const kindNow = () => "wanted" as Kind;
    expect(nextVisibleEntry(-1, 1, list, kindNow)).toBeNull();
  });

  it("runs out of entries at the ends", () => {
    const list = listOf(entry("a", null), entry("b", null));
    const kindNow = () => "wanted" as Kind;
    // Everything was decided: no neighbour in either direction.
    expect(nextVisibleEntry(0, 1, list, kindNow)).toBeNull();
    expect(nextVisibleEntry(1, -1, list, kindNow)).toBeNull();
  });
});
