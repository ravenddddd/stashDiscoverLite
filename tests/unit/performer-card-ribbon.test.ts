// @vitest-environment jsdom
/**
 * The corner ribbon on a performer card.
 *
 * It carries a class per kind so the colour follows the label — and that class
 * is the whole mechanism: a ribbon with the label and the tone prop but
 * without the class looks like every other ribbon, which is a bug you only
 * see by comparing two cards.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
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

describe("PerformerCard's ribbon", () => {
  it("names the kind on the element, which is what colours it", () => {
    expect(
      card("Co-star", "co").querySelector(".rating-banner")?.className
    ).toContain("sdl-card-ribbon-co");
    expect(
      card("Rank 3", "rank").querySelector(".rating-banner")?.className
    ).toContain("sdl-card-ribbon-rank");
    expect(
      card("2 new", "new").querySelector(".rating-banner")?.className
    ).toContain("sdl-card-ribbon-new");
  });

  it("defaults to the new-releases colour when no tone is given", () => {
    expect(card("2 new").querySelector(".rating-banner")?.className).toContain(
      "sdl-card-ribbon-new"
    );
  });
});
