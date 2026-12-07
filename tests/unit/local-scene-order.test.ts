// @vitest-environment jsdom
/**
 * The "in the library" picker's order: one box id can map to several local
 * records (duplicates are allowed), and the record the reader curated should
 * be the one at the top.
 */
import { describe, expect, it } from "vitest";
import type { LocalScene } from "@/features/dialog/actions/local-scenes";
import { orderLocalScenes } from "@/features/dialog/actions/local-scenes";

function scene(overrides: Partial<LocalScene>): LocalScene {
  return {
    id: "1",
    title: "",
    code: "",
    date: "",
    studio: "",
    screenshot: "",
    organized: false,
    updatedAt: "2026-01-01T00:00:00Z",
    height: 0,
    ...overrides,
  };
}

describe("the owned-scene order", () => {
  it("leads with the organized record, however old it is", () => {
    const newer = scene({ id: "new", updatedAt: "2026-06-01T00:00:00Z" });
    const curated = scene({
      id: "curated",
      organized: true,
      updatedAt: "2025-01-01T00:00:00Z",
    });
    expect(orderLocalScenes([newer, curated]).map((s) => s.id)).toEqual([
      "curated",
      "new",
    ]);
  });

  it("breaks organized ties by the most recently updated", () => {
    const older = scene({
      id: "older",
      organized: true,
      updatedAt: "2025-01-01T00:00:00Z",
    });
    const newer = scene({
      id: "newer",
      organized: true,
      updatedAt: "2026-01-01T00:00:00Z",
    });
    expect(orderLocalScenes([older, newer]).map((s) => s.id)).toEqual([
      "newer",
      "older",
    ]);
  });

  it("keeps a stable order when Stash touched them at once", () => {
    const a = scene({ id: "a" });
    const b = scene({ id: "b" });
    expect(orderLocalScenes([b, a]).map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("leaves the caller's array alone", () => {
    const rows = [scene({ id: "b" }), scene({ id: "a" })];
    orderLocalScenes(rows);
    expect(rows.map((s) => s.id)).toEqual(["b", "a"]);
  });
});
