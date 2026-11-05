// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { sessionState } from "@/features/tab/state/session";
import {
  buildSourceRow,
  makeChip,
  makePanelBtn,
  panelDesc,
  panelIcon,
  panelNote,
  panelTitle,
} from "@/features/tab/ui/bits";

beforeEach(() => {
  sessionState.droppedByWindow = 0;
  sessionState.searchQuery = "";
});

describe("chips and buttons", () => {
  it("builds the shared classes", () => {
    const chip = makeChip("hello", "warn");
    expect(chip.className).toBe("sdr-chip sdr-chip--warn");
    expect(chip.textContent).toBe("hello");

    const button = makePanelBtn("Retry", "primary", "sm");
    expect(button.type).toBe("button");
    expect(button.className).toBe("sdr-btn sdr-btn-sm sdr-btn-primary");
  });
});

describe("panel atoms", () => {
  it("titles each state and distinguishes the empty variants", () => {
    expect(panelTitle("loading")).toBe("Scanning sources…");
    expect(panelTitle("fatal")).toBe("Loading failed");
    expect(panelTitle("empty")).toBe("Nothing left to discover on the source");
    sessionState.droppedByWindow = 3;
    expect(panelTitle("empty")).toBe("Nothing left inside the time window");

    sessionState.searchQuery = "abc";
    expect(panelTitle("ignored-hidden")).toBe("No matching scenes");
  });

  it("builds icons, descriptions and notes", () => {
    expect(panelIcon("warn").className).toBe(
      "sdr-panel-icon sdr-panel-icon--warn"
    );
    expect(panelIcon("danger").innerHTML).toContain("<svg");
    expect(panelDesc("text").textContent).toBe("text");

    const note = panelNote("working", true, true);
    expect(note.className).toBe("sdr-find-note sdr-find-note--error");
    expect(note.querySelector(".sdr-spinner")).not.toBeNull();
    expect(note.textContent).toContain("working");
  });

  it("builds one row per source", () => {
    const row = buildSourceRow("StashDB", "ok", "12 fetched");
    expect(row.className).toBe("sdr-src-row");
    expect(row.querySelector(".sdr-src-dot--ok")).not.toBeNull();
    expect(row.textContent).toContain("StashDB");
    expect(
      buildSourceRow("X", "warn", "down", true).querySelector(
        ".sdr-src-status--warn"
      )
    ).not.toBeNull();
  });
});
