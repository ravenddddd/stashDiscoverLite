import { describe, expect, it } from "vitest";
import {
  normSearchText,
  rankSearchResults,
  searchQueryTokens,
  titleMatchScore,
} from "@/features/modal/search-rank";

describe("normSearchText", () => {
  it("lowercases, strips punctuation and collapses spaces", () => {
    expect(normSearchText("  SSIS-001:  A   Title! ")).toBe("ssis 001 a title");
  });

  it("keeps CJK text", () => {
    expect(normSearchText("北岡果林")).toBe("北岡果林");
  });
});

describe("searchQueryTokens", () => {
  it("drops stopwords and one-letter words", () => {
    expect(searchQueryTokens("The Best of A 24 Hour")).toEqual([
      "best",
      "24",
      "hour",
    ]);
  });
});

describe("titleMatchScore", () => {
  const query = "26 11 04 millie morgan";

  it("scores a full substring match as 1", () => {
    expect(
      titleMatchScore(
        normSearchText(query),
        searchQueryTokens(query),
        "DogHouseDigital 26 11 04 Millie Morgan"
      )
    ).toBe(1);
  });

  it("scores the share of matching words otherwise", () => {
    expect(
      titleMatchScore(
        normSearchText(query),
        searchQueryTokens(query),
        "Millie Morgan something"
      )
    ).toBeCloseTo(2 / 5);
  });

  it("scores an empty title as 0", () => {
    expect(titleMatchScore(query, searchQueryTokens(query), "")).toBe(0);
  });
});

function titles(count: number, prefix: string): Array<{ title: string }> {
  return Array.from({ length: count }, (_, index) => ({
    title: `${prefix} ${index}`,
  }));
}

describe("rankSearchResults", () => {
  it("returns the list untouched when nothing matches", () => {
    const list = titles(3, "unrelated");
    expect(rankSearchResults(list, "SSIS-001")).toEqual({
      primary: list,
      low: [],
    });
  });

  it("keeps short lists unfolded", () => {
    const list = [
      { title: "SSIS-001 the real one" },
      { title: "SSIS-001 extra" },
      { title: "unrelated release" },
    ];
    const ranked = rankSearchResults(list, "SSIS-001");
    expect(ranked.primary).toHaveLength(3);
    expect(ranked.low).toHaveLength(0);
  });

  it("folds weak matches once the list is long, keeping at least three", () => {
    const list = [...titles(3, "SSIS-001 exact"), ...titles(7, "unrelated")];
    const ranked = rankSearchResults(list, "SSIS-001");
    expect(ranked.primary).toHaveLength(3);
    expect(ranked.low).toHaveLength(7);
  });

  it("keeps the backend order for equal scores", () => {
    const list = [
      { title: "abc two" },
      { title: "abc one" },
      { title: "abc three" },
    ];
    const ranked = rankSearchResults(list, "abc");
    expect(ranked.primary.map((r) => r.title)).toEqual([
      "abc two",
      "abc one",
      "abc three",
    ]);
  });

  it("lets an adjacent date triple outrank an out-of-order one", () => {
    const list = [
      { title: "Site 26 04 11 Millie Morgan" },
      { title: "Site 26 11 04 Millie Morgan" },
    ];
    const ranked = rankSearchResults(list, "26 11 04 Millie Morgan");
    expect(ranked.primary[0]?.title).toBe("Site 26 11 04 Millie Morgan");
  });
});
