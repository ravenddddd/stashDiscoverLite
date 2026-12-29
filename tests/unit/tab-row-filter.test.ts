/**
 * The tab reads its library half from its criteria, not from a display value.
 *
 * A criterion the quick control cannot draw (an owned-only library half) leaves
 * that control on a display value; reading the display value instead of the
 * criterion made the read ask for the wrong half of the library.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { includeOwnedForRead } from "@/features/discover-tab/data/sources";
import { sessionState } from "@/features/discover-tab/state/session";

function criterion(type: string, value: string[]): string {
  return JSON.stringify({ type, modifier: "INCLUDES", value });
}

beforeEach(() => {
  sessionState.criteria = [];
});

describe("the tab's library half", () => {
  it("reads the owned criterion as include-owned", () => {
    sessionState.criteria = [criterion("library", ["owned"])];

    expect(includeOwnedForRead()).toBe(true);
  });

  it("reads the missing criterion as missing only", () => {
    sessionState.criteria = [criterion("library", ["missing"])];

    expect(includeOwnedForRead()).toBe(false);
  });

  it("reads no criterion as both halves", () => {
    expect(includeOwnedForRead()).toBe(true);
  });
});
