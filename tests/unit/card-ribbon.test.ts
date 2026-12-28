/**
 * The card ribbon's saved list: the reader's order, the switches, and the
 * reconciliation that keeps a stored value honest across builds.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CARD_RIBBON,
  enabledRibbonKinds,
  moveRibbonEntry,
  parseCardRibbon,
} from "@/config/card-ribbon";

describe("parseCardRibbon", () => {
  it("falls back to the default list for anything that is not a list", () => {
    for (const raw of [undefined, null, "", "not json", "{}", 42, "null"]) {
      expect(parseCardRibbon(raw)).toEqual(DEFAULT_CARD_RIBBON);
    }
  });

  it("keeps the reader's order and switches", () => {
    expect(
      parseCardRibbon([
        { kind: "owned", enabled: false },
        { kind: "wanted" },
        { kind: "preview", enabled: true },
      ])
    ).toEqual([
      { kind: "owned", enabled: false },
      { kind: "wanted", enabled: true },
      { kind: "preview", enabled: true },
      // The kinds the stored list predates are appended switched on.
      { kind: "hidden", enabled: true },
      { kind: "rank", enabled: true },
    ]);
  });

  it("drops an unknown kind and a repeat", () => {
    expect(
      parseCardRibbon([
        { kind: "preview" },
        { kind: "preview", enabled: false },
        { kind: "rating" },
      ])
    ).toEqual([
      { kind: "preview", enabled: true },
      { kind: "wanted", enabled: true },
      { kind: "hidden", enabled: true },
      { kind: "owned", enabled: true },
      { kind: "rank", enabled: true },
    ]);
  });

  it("reads the JSON string the settings map stores", () => {
    expect(enabledRibbonKinds('[{"kind":"hidden","enabled":false}]')).toEqual([
      "preview",
      "wanted",
      "owned",
      "rank",
    ]);
  });

  it("reads an order saved before the kind was renamed", () => {
    expect(enabledRibbonKinds('[{"kind":"ignored","enabled":false}]')).toEqual([
      "preview",
      "wanted",
      "owned",
      "rank",
    ]);
  });
});

describe("moveRibbonEntry", () => {
  it("moves one entry and leaves the rest in order", () => {
    const list = DEFAULT_CARD_RIBBON.slice(0, 3);
    expect(moveRibbonEntry(list, 0, 2).map((entry) => entry.kind)).toEqual([
      "wanted",
      "hidden",
      "preview",
    ]);
    expect(moveRibbonEntry(list, 2, 0).map((entry) => entry.kind)).toEqual([
      "hidden",
      "preview",
      "wanted",
    ]);
  });
});
