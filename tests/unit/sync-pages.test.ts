import { describe, expect, it } from "vitest";
import { planAfterPage } from "../../src/sync/pages";

const base = { perPage: 100, page: 1 };

describe("planAfterPage", () => {
  it("continues while a full page is still new", () => {
    expect(planAfterPage({ ...base, sceneCount: 100, knownCount: 3 })).toEqual({
      done: false,
      nextCursor: 2,
      full: false,
    });
  });

  it("stops at a short page and counts the target as fully walked", () => {
    expect(
      planAfterPage({ ...base, page: 3, sceneCount: 40, knownCount: 0 })
    ).toEqual({ done: true, nextCursor: 1, full: true });
  });

  it("stops when every id on the page was already known", () => {
    expect(
      planAfterPage({ ...base, page: 2, sceneCount: 100, knownCount: 100 })
    ).toEqual({ done: true, nextCursor: 1, full: false });
  });

  it("stops when the source says there is no more", () => {
    expect(
      planAfterPage({
        ...base,
        sceneCount: 100,
        knownCount: 0,
        hasMore: false,
      })
    ).toEqual({ done: true, nextCursor: 1, full: true });
  });

  it("stops a recent walk at the window boundary", () => {
    expect(
      planAfterPage({
        ...base,
        page: 5,
        sceneCount: 100,
        knownCount: 2,
        windowDone: true,
      })
    ).toEqual({ done: true, nextCursor: 1, full: true });
  });

  it("treats an empty page as finished", () => {
    expect(planAfterPage({ ...base, sceneCount: 0, knownCount: 0 })).toEqual({
      done: true,
      nextCursor: 1,
      full: true,
    });
  });
});
