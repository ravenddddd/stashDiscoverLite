// @vitest-environment jsdom
/**
 * One chip per local tag, however many source tags it was linked to.
 *
 * A local tag can carry two stash-box ids (two source tags merged in Stash),
 * and one scene can carry both. The card counts its chips per local record,
 * so the reader does not see the same name twice.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";

const local = vi.hoisted(() => ({
  tags: new Map<string, { id: string; name: string }>(),
  calls: 0,
}));

vi.mock("@/data/tag-links", () => ({
  lookupTags: async (_endpoint: string, ids: string[]) => {
    local.calls += 1;
    const out = new Map<string, { id: string; name: string }>();
    for (const id of ids) {
      const found = local.tags.get(id);
      if (found) out.set(id, found);
    }
    return out;
  },
}));

import { SceneCard } from "@/ui/cards/scene-card";
import { buildSceneCardView } from "@/ui/cards/scene-card-view";

function renderCard(): HTMLElement {
  return render(
    React.createElement(SceneCard, {
      view: buildSceneCardView(
        {
          scene: {
            id: "s1",
            title: "T",
            code: "ABC-001",
            details: "",
            release_date: "2024-01-01",
            duration: 3600,
            urls: [],
            studio: { id: "", name: "" },
            performers: [],
            tags: [
              { id: "t1", name: "Source A" },
              { id: "t2", name: "Source B" },
            ],
            images: [],
          },
        },
        { zoom: 0, showIgnored: true, ignored: false, today: "2026-01-01" }
      ),
      endpoint: "https://box.test/graphql",
    })
  ).container;
}

beforeEach(() => {
  local.tags.clear();
  local.calls = 0;
  setLocale("");
  installReactDom();
});

afterEach(cleanup);

describe("the scene card's tag count", () => {
  it("counts a merged local tag once", async () => {
    // Both source ids resolve to the same local record.
    local.tags.set("t1", { id: "local-1", name: "Local Tag" });
    local.tags.set("t2", { id: "local-1", name: "Local Tag" });

    const container = renderCard();
    await waitFor(() => {
      expect(container.querySelector(".tag-count")?.textContent).toBe("1");
    });
  });

  it("counts cloud tags by their own ids", async () => {
    local.tags.set("t1", { id: "local-1", name: "Local Tag" });

    const container = renderCard();
    await waitFor(() => {
      expect(container.querySelector(".tag-count")?.textContent).toBe("2");
    });
  });
});
