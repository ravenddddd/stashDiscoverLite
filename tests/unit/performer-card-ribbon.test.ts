// @vitest-environment jsdom
/**
 * The corner ribbon on a performer card.
 *
 * The tone prop decides the colour through `config/ribbon-colors` — the
 * colour is the whole mechanism: a ribbon with the label but without the
 * tone's colour looks like every other ribbon, which is a bug you only see by
 * comparing two cards.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { RIBBON_COLOR } from "@/config/ribbon-colors";
import { PerformerCard } from "@/native/components/Performers/PerformerCard";

afterEach(cleanup);

function card(badge: string, badgeTone?: "new" | "co" | "rank") {
  return render(
    React.createElement(PerformerCard, {
      performer: { name: "A", image: "a.jpg" },
      badge,
      badgeTone,
      onOpen: () => undefined,
    })
  ).container;
}

function ribbon(badge: string, badgeTone?: "new" | "co" | "rank") {
  return card(badge, badgeTone).querySelector<HTMLElement>(
    ".rating-banner"
  ) as HTMLElement;
}

/** CSSOM serialises an opaque rgba as rgb; compare the two in that shape. */
function colour(value: string): string {
  return value
    .replace(/\s+/g, "")
    .replace(/rgba\(([^,]+,[^,]+,[^,]+),1\)/, "rgb($1)");
}

describe("PerformerCard's ribbon", () => {
  it("paints the tone from the ribbon colour map", () => {
    for (const tone of ["co", "rank", "new"] as const) {
      const el = ribbon(`A ${tone} label`, tone);
      expect(el.dataset.sdlRibbon).toBe(tone);
      expect(colour(el.style.background)).toBe(colour(RIBBON_COLOR[tone]));
    }
  });

  it("defaults to the new-releases colour when no tone is given", () => {
    const el = ribbon("2 new");
    expect(el.dataset.sdlRibbon).toBe("new");
    expect(colour(el.style.background)).toBe(colour(RIBBON_COLOR.new));
  });
});
