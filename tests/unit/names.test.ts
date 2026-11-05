import { describe, expect, it } from "vitest";
import {
  nameVariants,
  normalizeNameKey,
  pushUniqueById,
} from "../../src/lib/names";

describe("normalizeNameKey", () => {
  it("folds full-width Latin and case", () => {
    expect(normalizeNameKey("ＡＩＫＡ")).toBe("aika");
    expect(normalizeNameKey("Aika")).toBe(normalizeNameKey("ＡＩＫＡ"));
  });

  it("removes the separators names are spelled with", () => {
    expect(normalizeNameKey("Aika-Honda")).toBe("aikahonda");
    expect(normalizeNameKey("Aika Honda")).toBe("aikahonda");
    expect(normalizeNameKey("三上・悠亜")).toBe("三上悠亜");
    expect(normalizeNameKey("三上，悠亜")).toBe("三上悠亜");
    expect(normalizeNameKey("Aika/Honda")).toBe("aikahonda");
  });

  it("is empty for nothing and for separator-only input", () => {
    expect(normalizeNameKey(null)).toBe("");
    expect(normalizeNameKey(undefined)).toBe("");
    expect(normalizeNameKey(" — ")).toBe("");
  });
});

describe("nameVariants", () => {
  it("keeps the whole name first, then each bracket half", () => {
    expect(nameVariants("三上悠亜 (Yua Mikami)")).toEqual([
      "三上悠亜 (Yua Mikami)",
      "三上悠亜",
      "Yua Mikami",
    ]);
  });

  it("accepts full-width brackets", () => {
    expect(nameVariants("三上悠亜（Yua Mikami）")).toEqual([
      "三上悠亜（Yua Mikami）",
      "三上悠亜",
      "Yua Mikami",
    ]);
  });

  it("leaves a name without brackets alone", () => {
    expect(nameVariants("  Aika Honda  ")).toEqual(["Aika Honda"]);
  });

  it("does not split a parenthetical in the middle", () => {
    expect(nameVariants("Aika (Honda) Smith")).toEqual(["Aika (Honda) Smith"]);
  });

  it("returns nothing for empty input", () => {
    expect(nameVariants("")).toEqual([]);
    expect(nameVariants(null)).toEqual([]);
  });
});

describe("pushUniqueById", () => {
  it("keeps the first entry and ignores a duplicate id", () => {
    const list = [{ id: "a", name: "first" }];
    pushUniqueById(list, { id: "a", name: "second" });
    expect(list).toEqual([{ id: "a", name: "first" }]);
  });

  it("appends a different id", () => {
    const list = [{ id: "a" }];
    pushUniqueById(list, { id: "b" });
    expect(list.map((entry) => entry.id)).toEqual(["a", "b"]);
  });
});
