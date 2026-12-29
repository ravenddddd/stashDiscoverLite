// @vitest-environment jsdom
/**
 * The state buttons on Stash's own entity pages only appear for entities that
 * have a source link, since only a linked entity can be followed or synced.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";

const api = vi.hoisted(() => ({
  callGQL: vi.fn(),
}));

vi.mock("@/api/stash", () => ({
  callGQL: api.callGQL,
}));

vi.mock("@/features/entity/state/store", () => ({
  entityStateOf: vi.fn(() => null),
  knownEntityStates: vi.fn(() => []),
  refreshEntityStates: vi.fn(async () => undefined),
  refreshOne: vi.fn(async () => undefined),
  setEntityState: vi.fn(async () => undefined),
  useEntityStates: Object.assign(() => null, {
    subscribe: vi.fn(() => () => undefined),
  }),
}));

import { installNativePages } from "@/features/entity/native-pages";

function page(url: string): void {
  window.history.pushState({}, "", url);
  document.body.innerHTML = "";
  const icons = document.createElement("div");
  icons.className = "name-icons";
  const heart = document.createElement("button");
  heart.className = "heart";
  icons.appendChild(heart);
  document.body.appendChild(icons);
  const actions = document.createElement("div");
  actions.className = "details-edit";
  document.body.appendChild(actions);
}

beforeEach(() => {
  installReactDom();
  api.callGQL.mockReset();
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("native entity state buttons", () => {
  it("appear only once the entity has a source link", async () => {
    api.callGQL.mockImplementation((_query: string, variables: unknown) => {
      const id = (variables as { id?: string } | undefined)?.id;
      const stash_ids =
        id === "2"
          ? [
              {
                endpoint: "https://stashdb.org/graphql",
                stash_id: "box-2",
              },
            ]
          : [];
      return Promise.resolve({
        findPerformer: { stash_ids },
      });
    });

    page("/performers/1");
    installNativePages();

    await waitFor(() => {
      expect(api.callGQL).toHaveBeenCalled();
    });
    await Promise.resolve();
    expect(document.querySelector(".sdl-state-slot")).toBeNull();

    page("/performers/2");
    window.dispatchEvent(new PopStateEvent("popstate"));

    await waitFor(() => {
      expect(document.querySelector(".sdl-state-slot")).not.toBeNull();
    });
    await waitFor(() => {
      expect(
        document.querySelectorAll(".sdl-state-slot .sdl-state-btn").length
      ).toBe(2);
    });
  });
});
