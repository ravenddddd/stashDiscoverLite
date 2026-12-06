// @vitest-environment jsdom
/**
 * "Import favourites".
 *
 * The rules worth pinning: ignored favourites are never written by a bulk
 * action, already-subscribed ones are not written again (the button's count
 * is what it says), performers go out as one bulk update while studios and
 * tags — whose bulk inputs have no `custom_fields` — go one by one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { setLocale, setNativeFormatter } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import {
  favoriteDoneText,
  favoriteSummary,
  fetchFavorites,
  ImportFavoritesDialog,
  planFavorites,
  subscribeFavorites,
} from "@/features/settings/import/favorites";

const { callGQL, refreshEntityStates } = vi.hoisted(() => ({
  callGQL: vi.fn(),
  refreshEntityStates: vi.fn(),
}));

vi.mock("@/api/stash", () => ({ callGQL }));
vi.mock("@/features/entity/state/entity-state-store", () => ({
  refreshEntityStates,
}));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setLocale("");
  // The kind rows read Stash's own words; the bridge is what supplies them.
  setNativeFormatter((descriptor) => {
    const labels: Record<string, string> = {
      performer: "Performer",
      performers: "Performers",
      studio: "Studio",
      studios: "Studios",
      tag: "Tag",
      tags: "Tags",
    };
    return labels[descriptor.id] ?? descriptor.id;
  });
  installReactDom();
});

afterEach(() => {
  cleanup();
  setNativeFormatter(null);
});

const STATE = "plugin.stashDiscoverLite.state";

describe("planFavorites", () => {
  it("subscribes the plain favourites and leaves the rest alone", () => {
    expect(
      planFavorites([
        { id: "a", state: null },
        { id: "b", state: "ignored" },
        { id: "c", state: "subscribed" },
      ])
    ).toEqual({ subscribe: ["a"], ignored: 1, subscribed: 1 });
  });

  it("says nothing of an empty list", () => {
    expect(planFavorites([])).toEqual({
      subscribe: [],
      ignored: 0,
      subscribed: 0,
    });
  });
});

describe("favoriteSummary", () => {
  it("counts the whole and what the action leaves out", () => {
    const text = favoriteSummary({
      subscribe: ["a"],
      ignored: 1,
      subscribed: 1,
    });
    expect(text).toContain("3 favourited: 1 ignored, 1 already subscribed");
  });
});

describe("fetchFavorites", () => {
  it("reads the favourite flag of each kind, under its own field name", async () => {
    callGQL.mockResolvedValue({
      findPerformers: {
        performers: [
          { id: 7, custom_fields: { [STATE]: "ignored" } },
          { id: 8, custom_fields: null },
        ],
      },
    });
    const rows = await fetchFavorites("performer");
    expect(rows).toEqual([
      { id: "7", state: "ignored" },
      { id: "8", state: null },
    ]);
    const [query, variables] = callGQL.mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(query).toContain("findPerformers");
    expect(variables).toEqual({ f: { filter_favorites: true } });
  });
});

describe("subscribeFavorites", () => {
  it("sends performers as one bulk update with partial custom fields", async () => {
    callGQL.mockResolvedValue({});
    await subscribeFavorites("performer", ["1", "2"]);
    expect(callGQL).toHaveBeenCalledTimes(1);
    const [query, variables] = callGQL.mock.calls[0] as [
      string,
      { input: Record<string, unknown> },
    ];
    expect(query).toContain("bulkPerformerUpdate");
    expect(variables.input).toEqual({
      ids: ["1", "2"],
      custom_fields: { partial: { [STATE]: "subscribed" } },
    });
  });

  it("updates studios one at a time — their bulk input has no custom_fields", async () => {
    callGQL.mockResolvedValue({});
    await subscribeFavorites("studio", ["11", "12"]);
    expect(callGQL).toHaveBeenCalledTimes(2);
    const ids = callGQL.mock.calls.map(
      ([, variables]) => (variables as { input: { id: string } }).input.id
    );
    expect(ids.sort()).toEqual(["11", "12"]);
    for (const [query] of callGQL.mock.calls) {
      expect(query).toContain("studioUpdate");
    }
  });
});

function favourites() {
  callGQL.mockImplementation(async (query: string) => {
    if (query.includes("findPerformers")) {
      return {
        findPerformers: {
          performers: [
            { id: "1", custom_fields: {} },
            { id: "2", custom_fields: { [STATE]: "ignored" } },
            { id: "3", custom_fields: { [STATE]: "subscribed" } },
          ],
        },
      };
    }
    if (query.includes("findStudios")) {
      return { findStudios: { studios: [{ id: "11", custom_fields: {} }] } };
    }
    if (query.includes("findTags")) return { findTags: { tags: [] } };
    if (query.includes("bulkPerformerUpdate"))
      return { bulkPerformerUpdate: [] };
    return { studioUpdate: { id: "11" } };
  });
}

describe("the dialog", () => {
  it("counts each kind, then writes the favourites that are not ignored", async () => {
    favourites();
    const onDone = vi.fn();
    const onClose = vi.fn();
    render(React.createElement(ImportFavoritesDialog, { onClose, onDone }));

    // The performer row says what the action will do with its three.
    const row = await screen.findByText("Performer");
    const summary = row.closest(".setting")?.querySelector(".sub-heading");
    expect(summary?.textContent).toContain(
      "3 favourited: 1 ignored, 1 already subscribed"
    );

    const confirm = screen.getByRole("button", { name: "Subscribe 2" });
    fireEvent.click(confirm);

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onDone).toHaveBeenCalledWith({
      subscribed: 2,
      skipped: 1,
      byKind: { performer: 1, studio: 1, tag: 0 },
    });
    expect(onClose).toHaveBeenCalled();
    expect(refreshEntityStates).toHaveBeenCalled();

    // The ignored one was never in a write.
    const writes = callGQL.mock.calls.filter(([query]) =>
      /bulkPerformerUpdate|studioUpdate|tagUpdate/.test(String(query))
    );
    for (const [, variables] of writes) {
      const input = (variables as { input: Record<string, unknown> }).input;
      const ids = (input.ids as string[] | undefined) ?? [input.id];
      expect(ids).not.toContain("2");
    }
  });

  it("does not write anything when a kind is switched off", async () => {
    favourites();
    const onDone = vi.fn();
    render(
      React.createElement(ImportFavoritesDialog, {
        onClose: vi.fn(),
        onDone,
      })
    );
    await screen.findByText("Studio");
    // Switch the performer row off: only the studio's 1 remains.
    const performerSwitch = document.getElementById(
      "sdl-favorites-performer"
    ) as HTMLInputElement;
    fireEvent.click(performerSwitch);
    const confirm = await screen.findByRole("button", {
      name: "Subscribe 1",
    });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(onDone).toHaveBeenCalledWith({
        subscribed: 1,
        skipped: 0,
        byKind: { performer: 0, studio: 1, tag: 0 },
      })
    );
  });
});

describe("the done toast", () => {
  it("names each kind that got a row, and leaves the empty ones out", () => {
    expect(
      favoriteDoneText({
        subscribed: 3,
        skipped: 0,
        byKind: { performer: 2, studio: 1, tag: 0 },
      })
    ).toBe("Subscribed 2 Performers, 1 Studio");
  });
});
