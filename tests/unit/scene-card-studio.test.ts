// @vitest-environment jsdom
/**
 * The card's studio line prefers the library's own name.
 *
 * The card's performers and tags already take the local record's name, and so
 * does the detail modal's studio. The line on the card used to keep the
 * source's name, so a studio renamed in Stash read differently in the two
 * places it appears.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";

const local = vi.hoisted(() => ({
  rows: new Map<string, { id: string; name: string }>(),
  calls: 0,
}));

vi.mock("@/data/studio-links", () => ({
  lookupStudios: async (_endpoint: string, ids: string[]) => {
    local.calls += 1;
    const out = new Map<string, { id: string; name: string }>();
    for (const id of ids) {
      const found = local.rows.get(id);
      if (found) out.set(id, found);
    }
    return out;
  },
}));

import { SceneCard } from "@/ui/cards/scene-card";
import { buildSceneCardView } from "@/ui/cards/scene-card-view";

function view() {
  return buildSceneCardView(
    {
      scene: {
        id: "s1",
        title: "T",
        code: "ABC-001",
        details: "",
        release_date: "2024-01-01",
        duration: 3600,
        urls: [],
        studio: { id: "st", name: "Box Studio" },
        performers: [],
        tags: [],
        images: [],
      },
    },
    { zoom: 0, showIgnored: true, ignored: false, today: "2026-01-01" }
  );
}

function renderCard(): HTMLElement {
  return render(
    React.createElement(SceneCard, {
      view: view(),
      endpoint: "https://box.test/graphql",
    })
  ).container;
}

beforeEach(() => {
  local.rows.clear();
  local.calls = 0;
  setLocale("");
  installReactDom();
});

afterEach(cleanup);

describe("the scene card's studio line", () => {
  it("shows the library's name for a linked studio", async () => {
    local.rows.set("st", { id: "local-1", name: "Local Studio" });
    const container = renderCard();

    await waitFor(() => {
      expect(container.querySelector(".studio-overlay")?.textContent).toContain(
        "Local Studio"
      );
    });
  });

  it("keeps the source's name for a studio the library does not hold", async () => {
    const container = renderCard();
    await waitFor(() => {
      expect(local.calls).toBeGreaterThan(0);
    });
    const text = container.querySelector(".studio-overlay")?.textContent;
    expect(text).toContain("Box Studio");
    expect(text).not.toContain("Local Studio");
  });
});
