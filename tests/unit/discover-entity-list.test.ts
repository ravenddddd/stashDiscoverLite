// @vitest-environment jsdom
/**
 * The entity pages' list keeps its page in the address like every other list.
 *
 * It used to read and write `?page=`, while the injected tab and the drill
 * views use `?p=`. One page parameter, one reader (`lib/url`); these two
 * helpers are the entity list's half of that contract.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { pageFromUrl, writePageToUrl } from "@/discover/views/entity-scenes";

function visit(search: string): void {
  window.history.replaceState({}, "", `/plugins/stashDiscoverLite/x${search}`);
}

beforeEach(() => {
  visit("");
});

describe("pageFromUrl", () => {
  it("reads the shared p parameter", () => {
    visit("?p=3");
    expect(pageFromUrl()).toBe(3);
  });

  it("counts an absent or first page as page 1", () => {
    expect(pageFromUrl()).toBe(1);
    visit("?p=1");
    expect(pageFromUrl()).toBe(1);
  });

  it("ignores the retired page parameter", () => {
    // The old name is not a second spelling; a stale link opens page one.
    visit("?page=3");
    expect(pageFromUrl()).toBe(1);
  });
});

describe("writePageToUrl", () => {
  it("writes the shared p parameter beside the others", () => {
    visit("?endpoint=https%3A%2F%2Fbox%2Fgraphql");
    writePageToUrl(2);
    expect(window.location.search).toBe(
      "?endpoint=https%3A%2F%2Fbox%2Fgraphql&p=2"
    );
  });

  it("drops the parameter on page one", () => {
    visit("?p=5");
    writePageToUrl(1);
    expect(window.location.search).toBe("");
  });

  it("replaces the address instead of stacking history", () => {
    // The back button should leave the page, not step through its pages.
    const before = window.history.length;
    writePageToUrl(2);
    expect(window.history.length).toBe(before);
    expect(window.location.search).toBe("?p=2");
  });
});
