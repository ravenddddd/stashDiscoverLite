/**
 * The tab reads and filters by its criteria, not by the toolbar's one-word
 * view of them.
 *
 * A criterion the quick control cannot draw (two decision states, an
 * owned-only library half) leaves that control on a display value; reading
 * or filtering by that value dropped rows the criterion named, and an
 * owned-only criterion beside a `missing_only` read matched nothing at all.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { EntityWorkItem } from "@/data/entity-works";
import {
  getFilteredMissing,
  includeOwnedForRead,
  sceneStateSet,
} from "@/features/discover-tab/data/sources";
import { sessionState } from "@/features/discover-tab/state/session";

function row(id: string, state?: string): EntityWorkItem {
  return {
    key: `https://box.test/graphql:${id}`,
    endpoint: "https://box.test/graphql",
    scene: { id },
    state,
  } as unknown as EntityWorkItem;
}

function criterion(type: string, value: string[]): string {
  return JSON.stringify({ type, modifier: "INCLUDES", value });
}

beforeEach(() => {
  sessionState.criteria = [];
  sessionState.cachedMissing = [];
  sessionState.sceneState = "normal";
  sessionState.includeOwned = false;
});

describe("the tab's decision filter", () => {
  it("keeps every state a multi-valued criterion names", () => {
    sessionState.criteria = [criterion("scene_state", ["wanted", "ignored"])];
    // What the frozen button shows is one word; it must not narrow the rows.
    sessionState.sceneState = "wanted";
    sessionState.cachedMissing = [
      row("1", "wanted"),
      row("2", "ignored"),
      row("3"),
    ];

    expect(getFilteredMissing().map((item) => item.scene?.id)).toEqual([
      "1",
      "2",
    ]);
  });

  it("needs the named state only", () => {
    sessionState.criteria = [criterion("scene_state", ["normal"])];
    sessionState.sceneState = "wanted";
    sessionState.cachedMissing = [
      row("1", "wanted"),
      row("2", "ignored"),
      row("3"),
    ];

    expect(getFilteredMissing().map((item) => item.scene?.id)).toEqual(["3"]);
  });

  it("has no filter when the list names no state", () => {
    sessionState.cachedMissing = [
      row("1", "wanted"),
      row("2", "ignored"),
      row("3"),
    ];

    expect(getFilteredMissing()).toHaveLength(3);
  });

  it("treats unknown values as every state", () => {
    sessionState.criteria = [criterion("scene_state", ["future"])];

    expect(sceneStateSet()).toBeNull();
  });
});

describe("the tab's library half", () => {
  it("reads the owned criterion as include-owned, not the frozen display", () => {
    sessionState.criteria = [criterion("library", ["owned"])];
    // The frozen switch fell back to the saved default (missing only).
    sessionState.includeOwned = false;

    expect(includeOwnedForRead()).toBe(true);
  });

  it("reads the missing criterion as missing only", () => {
    sessionState.criteria = [criterion("library", ["missing"])];
    sessionState.includeOwned = true;

    expect(includeOwnedForRead()).toBe(false);
  });

  it("reads no criterion as both halves", () => {
    expect(includeOwnedForRead()).toBe(true);
  });
});
