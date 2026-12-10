/**
 * The scene sources: which loader a page read takes, and the window it asks
 * for.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  loadStoredWorksPage: vi.fn((_input: Record<string, unknown>) =>
    Promise.resolve({ input: _input })
  ),
  loadCoStarsPage: vi.fn((_input: Record<string, unknown>) =>
    Promise.resolve({ input: _input })
  ),
  loadStreamWorksPage: vi.fn((_input: Record<string, unknown>) =>
    Promise.resolve({ input: _input })
  ),
}));
vi.mock("@/data/entity-works", () => ({
  loadStoredWorksPage: (input: Record<string, unknown>) =>
    api.loadStoredWorksPage(input),
  loadCoStarsPage: (input: Record<string, unknown>) =>
    api.loadCoStarsPage(input),
  loadStreamWorksPage: (input: Record<string, unknown>) =>
    api.loadStreamWorksPage(input),
}));

import { storedSceneWindow, streamSceneWindow } from "@/data/scene-window";

const HOST = {
  box: { endpoint: "https://box.test/graphql", name: "Box" },
  entityType: "performer" as const,
  stashIds: ["p1", "p2"],
  perPage: 40,
  sort: "date",
  direction: "desc" as const,
  seed: 7,
  q: "abc",
  criteria: { released: { value: ["released"] } },
  includeOwned: true,
};

beforeEach(() => {
  api.loadStoredWorksPage.mockClear();
  api.loadCoStarsPage.mockClear();
  api.loadStreamWorksPage.mockClear();
});

describe("storedSceneWindow", () => {
  it("reads one page of the works list", async () => {
    await storedSceneWindow(HOST).read(3);

    expect(api.loadStoredWorksPage).toHaveBeenCalledWith(
      expect.objectContaining({
        box: HOST.box,
        entityType: "performer",
        stashIds: ["p1", "p2"],
        offset: 80,
        limit: 40,
        sort: "date",
        direction: "desc",
        seed: 7,
        q: "abc",
        criteria: HOST.criteria,
        includeOwned: true,
      })
    );
    expect(api.loadCoStarsPage).not.toHaveBeenCalled();
  });

  it("forwards the subscription cutoff to the works read", async () => {
    await storedSceneWindow({ ...HOST, since: "2026-11-03" }).read(1);

    expect(api.loadStoredWorksPage).toHaveBeenCalledWith(
      expect.objectContaining({ since: "2026-11-03" })
    );
  });

  it("names the co-star read by one id and never sends it `since`", async () => {
    await storedSceneWindow({
      ...HOST,
      coStarred: true,
      since: "2026-11-03",
    }).read(2);

    const input = api.loadCoStarsPage.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(input.stashIds).toEqual(["p1"]);
    expect(input.offset).toBe(40);
    expect(input).not.toHaveProperty("since");
    expect(api.loadStoredWorksPage).not.toHaveBeenCalled();
  });

  it("drops empty ids and keeps the first one for the co-star read", async () => {
    await storedSceneWindow({
      ...HOST,
      stashIds: ["", "p9"],
      coStarred: true,
    }).read(1);

    const input = api.loadCoStarsPage.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    expect(input.stashIds).toEqual(["p9"]);
  });
});

describe("streamSceneWindow", () => {
  it("reads one page of the stream and honours the quick flag", async () => {
    await streamSceneWindow(HOST).read(3, { quick: true });

    expect(api.loadStreamWorksPage).toHaveBeenCalledWith(
      expect.objectContaining({
        box: HOST.box,
        entityType: "performer",
        stashIds: ["p1", "p2"],
        offset: 80,
        limit: 40,
        sort: "date",
        direction: "desc",
        seed: 7,
        q: "abc",
        criteria: HOST.criteria,
        includeOwned: true,
        quick: true,
      })
    );
    expect(api.loadStoredWorksPage).not.toHaveBeenCalled();
    expect(api.loadCoStarsPage).not.toHaveBeenCalled();
  });

  it("only marks a read quick when the caller asks", async () => {
    await streamSceneWindow(HOST).read(1);

    expect(api.loadStreamWorksPage).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 0, quick: false })
    );
  });

  it("drops empty ids from the stream", async () => {
    await streamSceneWindow({ ...HOST, stashIds: ["", "p9"] }).read(1);

    expect(api.loadStreamWorksPage).toHaveBeenCalledWith(
      expect.objectContaining({ stashIds: ["p9"] })
    );
  });
});
