// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installOverlayStubs } from "./helpers/overlay-stubs";

const copyText = vi.fn();
const lookupPerformers = vi.fn();
const lookupTags = vi.fn();
vi.mock("copy-text-to-clipboard", () => ({
  default: (...args: unknown[]) => copyText(...args),
}));
vi.mock("@/data/performer-links", () => ({
  lookupPerformers: (...args: unknown[]) => lookupPerformers(...args),
}));
vi.mock("@/data/tag-links", () => ({
  lookupTags: (...args: unknown[]) => lookupTags(...args),
}));
vi.mock("@/data/studio-links", () => ({
  lookupStudios: () => Promise.resolve(new Map()),
}));

import {
  ModalDetails,
  setModalDetails,
  setModalDetailsHandlers,
} from "@/features/modal/ui/details";
import { setNativeFormatter } from "@/lib/i18n";

// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { act, cleanup, render } from "@testing-library/react";

let container: HTMLElement;
const onPerformer = vi.fn();
const toast = vi.fn();

function renderDetails(item: unknown, scene: unknown): void {
  act(() => {
    setModalDetails(item, scene);
  });
}

/** The labels Stash supplies for the ids this block asks for. */
const NATIVE_LABELS: Record<string, string> = {
  scene_code: "Studio Code",
  production_date: "Production Date",
  duration: "Duration",
  director: "Director",
  studio: "Studio",
  performers: "Performers",
  tags: "Tags",
  details: "Details",
  urls: "URLs",
  age_on_date: "{age} at production",
};

beforeEach(() => {
  installOverlayStubs();
  vi.clearAllMocks();
  setNativeFormatter((descriptor, values) => {
    const text = NATIVE_LABELS[descriptor.id] ?? descriptor.id;
    return text.replace(/\{(\w+)\}/g, (match, name: string) =>
      values?.[name] === undefined ? match : String(values[name])
    );
  });
  copyText.mockReturnValue(true);
  lookupPerformers.mockResolvedValue(new Map());
  lookupTags.mockResolvedValue(new Map());
  document.body.innerHTML = "";
  (
    globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  setModalDetailsHandlers({ onPerformer, toast });
  container = render(React.createElement(ModalDetails, null)).container;
});

afterEach(() => {
  cleanup();
  setNativeFormatter(null);
  vi.useRealTimers();
});

describe("the details block", () => {
  it("renders the metadata and the source in Stash's detail layout", () => {
    renderDetails(
      { boxName: "StashDB" },
      {
        title: "A Scene",
        code: "ABC-001",
        release_date: "2026-10-02",
        production_date: "2026-09-01",
        duration: 1800,
        director: "Director A",
        studio: { name: "Test Studio" },
      }
    );

    expect(container.querySelectorAll(".detail-item").length).toBeGreaterThan(
      0
    );
    expect(container.querySelector(".detail-item-title")?.textContent).toBe(
      "Studio Code"
    );
    expect(container.textContent).toContain("ABC-001");
    expect(container.textContent).toContain("2026-10-02");
    expect(container.textContent).toContain("2026-09-01");
    expect(container.textContent).toContain("30:00");
    expect(container.textContent).toContain("Director A");
    expect(container.textContent).toContain("Test Studio");
    expect(container.querySelector(".sdl-studio-card")).not.toBeNull();
    expect(container.querySelector(".sdl-studio-card")?.textContent).toContain(
      "Test Studio"
    );
    // No logo in the fixture: the native video glyph stands in for it.
    expect(container.querySelector(".sdl-studio-fallback")).not.toBeNull();
    // The source is its own row, drawn as Stash's stash-id pill.
    const pill = container.querySelector(".stash-id-pill");
    expect(pill).not.toBeNull();
    expect(pill?.textContent).toContain("StashDB");
  });

  it("keeps each metadata cell when the scene has no value", () => {
    // Studio code, release date, duration and director draw their titles
    // either way: a missing value is "the source has none", not a field this
    // page never shows, and the grid keeps its columns.
    renderDetails({ boxName: "StashDB" }, {});
    const labels = Array.from(
      container.querySelectorAll(".sdl-detail-group .detail-item-title")
    ).map((element) => element.textContent);
    expect(labels).toEqual(
      expect.arrayContaining([
        "Studio Code",
        "Release Date",
        "Duration",
        "Director",
      ])
    );
    // No code, nothing to copy: the cell is not a copy target.
    expect(container.querySelector(".sdl-code-copyable")).toBeNull();
  });

  it("copies the code when there is one", () => {
    renderDetails({ boxName: "StashDB" }, { code: "ABC-001" });
    const cell = container.querySelector(".sdl-code-copyable") as HTMLElement;
    expect(cell).not.toBeNull();
    cell.click();
    expect(copyText).toHaveBeenCalledWith("ABC-001");
  });

  it("renders performer pills and hands the pill to the avatar card", () => {
    renderDetails(
      { boxName: "StashDB" },
      {
        code: "ABC-001",
        release_date: "2026-10-02",
        performers: [
          {
            performer: {
              id: "p1",
              name: "Fem",
              gender: "FEMALE",
              birth_date: "1990-01-02",
              country: "JP",
            },
          },
          { performer: { id: "p2", name: "Masc", gender: "MALE" } },
          { performer: { name: null } },
        ],
      }
    );

    const tiles = container.querySelectorAll(".sdl-performer-tile");
    expect(tiles).toHaveLength(2);
    expect(tiles[0]?.querySelector(".performer-card")).not.toBeNull();
    expect(tiles[0]?.textContent).toContain("Fem");
    expect(
      tiles[0]?.querySelector(".performer-card__age")?.textContent
    ).toContain("36");
    expect(tiles[0]?.querySelector(".fi-jp")).not.toBeNull();

    // Native's card is a link in two places and nothing else: the portrait
    // opens the performer, the tile body does not.
    act(() => {
      (tiles[0]?.querySelector("a") as HTMLElement).click();
    });
    expect(onPerformer).toHaveBeenCalledTimes(1);
    expect(onPerformer.mock.calls[0]?.[0]).toMatchObject({
      boxName: "StashDB",
    });
    expect(onPerformer.mock.calls[0]?.[1]).toMatchObject({ name: "Fem" });
  });

  it("prefers the local performer and marks the rest", async () => {
    lookupPerformers.mockResolvedValue(
      new Map([
        [
          "p1",
          {
            id: "42",
            name: "Local Fem",
            gender: "FEMALE",
            birth_date: "2000-01-02",
            country: "JP",
            image_path: "/performer/42/image",
          },
        ],
      ])
    );

    await act(async () => {
      setModalDetails(
        { boxName: "StashDB", endpoint: "https://stashdb.org/graphql" },
        {
          code: "ABC-001",
          release_date: "2026-10-02",
          performers: [
            {
              performer: {
                id: "p1",
                name: "Box Fem",
                gender: "FEMALE",
                birth_date: "1990-01-02",
                country: "US",
                images: [{ url: "https://box/1.jpg" }],
              },
            },
            { performer: { id: "p2", name: "Box Other", gender: "MALE" } },
          ],
        }
      );
      await new Promise((done) => setTimeout(done, 0));
    });

    const tiles = container.querySelectorAll(".sdl-performer-tile");
    expect(tiles[0]?.textContent).toContain("Local Fem");
    expect(tiles[0]?.textContent).not.toContain("Box Fem");
    expect(tiles[0]?.querySelector("img")?.getAttribute("src")).toContain(
      "/performer/42/image"
    );
    expect(tiles[0]?.querySelector(".sdl-title-cloud")).toBeNull();

    const badge = tiles[1]?.querySelector(".sdl-title-cloud");
    expect(badge).not.toBeNull();
    expect(badge?.getAttribute("title")).toBe("Not in library");

    act(() => {
      (tiles[0]?.querySelector("a") as HTMLElement).click();
    });
    expect(onPerformer.mock.calls[0]?.[1]).toMatchObject({
      name: "Local Fem",
      localId: "42",
    });

    act(() => {
      (tiles[1]?.querySelector("a") as HTMLElement).click();
    });
    expect(onPerformer.mock.calls[1]?.[1]).toMatchObject({
      name: "Box Other",
    });
    expect(onPerformer.mock.calls[1]?.[1]?.localId).toBeUndefined();
  });

  it("links local tags and marks the rest", async () => {
    lookupTags.mockResolvedValue(
      new Map([["t1", { id: "7", name: "Local Tag" }]])
    );

    await act(async () => {
      setModalDetails(
        { boxName: "StashDB", endpoint: "https://stashdb.org/graphql" },
        {
          tags: [
            { id: "t1", name: "Box Tag" },
            { id: "t2", name: "Box Only" },
          ],
        }
      );
      await new Promise((done) => setTimeout(done, 0));
    });

    const links = [...container.querySelectorAll(".tag-link a")];
    expect(links).toHaveLength(2);
    expect(links[0]?.textContent).toBe("Local Tag");
    // Both open the plugin's tag page: the box id is what it is keyed by.
    expect(links[0]?.getAttribute("href")).toContain(
      "/plugins/stashDiscoverLite/tag/t1"
    );
    expect(links[0]?.getAttribute("title")).toBeNull();

    expect(links[1]?.textContent).toBe("Box Only");
    // A source-only tag opens this plugin's tag page, not the box website.
    expect(links[1]?.getAttribute("href")).toContain(
      "/plugins/stashDiscoverLite/tag/t2"
    );
    expect(links[1]?.getAttribute("href")).toContain("endpoint=");
    expect(links[1]?.getAttribute("title")).toBe("Not in library");
  });

  it("renders tags, synopsis and urls", () => {
    renderDetails(
      { boxName: "StashDB", endpoint: "https://stashdb.org/graphql" },
      {
        code: "ABC-001",
        tags: [{ id: "t1", name: "Tag One" }, { name: null }],
        details: "A synopsis",
        urls: [
          { url: "https://example.test/a", site: { name: "Example" } },
          { url: "https://example.test/b", site: null },
        ],
      }
    );

    // One tag chip and two link chips.
    expect(container.querySelectorAll(".tag-item")).toHaveLength(3);
    expect(container.querySelector(".sdl-synopsis-text")?.textContent).toBe(
      "A synopsis"
    );
    expect(container.querySelector(".sdl-link-group-title")?.textContent).toBe(
      "Other"
    );
    const links = [...container.querySelectorAll(".sdl-link-chip")];
    expect(links).toHaveLength(2);
    expect(links[0]?.textContent).toBe("Example");
    // No site name: the chip falls back to the host.
    expect(links[1]?.textContent).toBe("example.test");
  });

  it("groups links by the box category and keeps one chip per URL", () => {
    renderDetails(
      { boxName: "StashDB", endpoint: "https://stashdb.org/graphql" },
      {
        urls: [
          {
            url: "https://r18.test/a",
            site: {
              name: "R18.dev",
              category: { name: "Third-party databases", sort_order: 5 },
            },
          },
          {
            url: "https://attackers.test/a",
            site: {
              name: "Attackers",
              icon: "https://box.test/icon",
              category: { name: "Primary sources", sort_order: 0 },
            },
          },
          {
            url: "https://dmm.test/a",
            site: {
              name: "DMM/FANZA",
              category: {
                name: "Content distribution platforms",
                sort_order: 2,
              },
            },
          },
          {
            url: "https://dmm.test/b",
            site: {
              name: "DMM/FANZA",
              category: {
                name: "Content distribution platforms",
                sort_order: 2,
              },
            },
          },
        ],
      }
    );

    expect(
      [...container.querySelectorAll(".sdl-link-group-title")].map(
        (node) => node.textContent
      )
    ).toEqual([
      "Primary sources",
      "Content distribution platforms",
      "Third-party databases",
    ]);
    const groups = container.querySelectorAll(".sdl-link-group");
    expect(groups[1]?.querySelectorAll(".sdl-link-chip")).toHaveLength(2);
    expect(
      groups[0]?.querySelector(".sdl-link-icon")?.getAttribute("src")
    ).toBe("https://box.test/icon");
  });

  it("copies the code and flashes the copied state", async () => {
    vi.useFakeTimers();
    renderDetails({ boxName: "StashDB" }, { code: "ABC-001" });
    const code = container.querySelector(".sdl-code-copyable") as HTMLElement;

    act(() => {
      code.click();
    });
    expect(copyText).toHaveBeenCalledWith("ABC-001");
    expect(code.className).toContain("sdl-copied");

    act(() => {
      vi.advanceTimersByTime(800);
    });
    expect(code.className).not.toContain("sdl-copied");
  });

  it("reports a failed copy", async () => {
    copyText.mockReturnValue(false);
    renderDetails({ boxName: "StashDB" }, { code: "ABC-001" });

    act(() => {
      (container.querySelector(".sdl-code-copyable") as HTMLElement).click();
    });
    await vi.waitFor(() => expect(toast).toHaveBeenCalled());
  });
});
