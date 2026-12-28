// @vitest-environment jsdom
/**
 * The per-source request-limit dialog: one row per configured source, the
 * Stash fallback placeholder, validation and the saved map. Every field is
 * edited locally and only written when Save is pressed.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setLocale, t } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import { SourceRateLimitSetting } from "@/features/settings/sources/rate-limit-dialog";
import type { SourceRow } from "@/api/sources";
import type { SourceRateLimits } from "@/config/source-rate-limits";

const ROWS: SourceRow[] = [
  {
    endpoint: "https://javstash.org/graphql",
    name: "JavStash",
    listed: true,
    enabled: true,
    status: "ok",
    stash_rate_limit: 240,
  },
  {
    endpoint: "https://stashdb.org/graphql",
    name: "StashDB",
    listed: true,
    enabled: false,
    status: "ok",
    stash_rate_limit: 60,
  },
];

let saved: SourceRateLimits[] = [];

function open(raw?: unknown, rows: SourceRow[] = ROWS): HTMLElement {
  const { container } = render(
    React.createElement(SourceRateLimitSetting, {
      rows,
      raw,
      onSave: (limits: SourceRateLimits) => saved.push(limits),
    })
  );
  const button = container.querySelector(
    ".sdl-source-rate-open"
  ) as HTMLElement | null;
  expect(button).not.toBeNull();
  fireEvent.click(button as HTMLElement);
  return container;
}

function inputFor(container: HTMLElement, endpoint: string): HTMLInputElement {
  const row = container.querySelector(
    `.sdl-rate-row[data-endpoint="${endpoint}"]`
  );
  const input = row?.querySelector("input") as HTMLInputElement | null;
  if (!input) throw new Error(`no input for ${endpoint}`);
  return input;
}

function saveButton(container: HTMLElement): HTMLButtonElement {
  const button = container.querySelector(
    ".sdl-source-rate-save"
  ) as HTMLButtonElement | null;
  if (!button) throw new Error("no save button");
  return button;
}

beforeEach(() => {
  setLocale("");
  saved = [];
  installReactDom();
});

afterEach(() => {
  cleanup();
});

describe("SourceRateLimitSetting", () => {
  it("lists every configured source, including a switched-off one", () => {
    const container = open(
      JSON.stringify({ "https://stashdb.org/graphql": 45 })
    );
    const rows = [...container.querySelectorAll(".sdl-rate-row")];
    expect(rows.map((row) => row.getAttribute("data-endpoint"))).toEqual([
      "https://javstash.org/graphql",
      "https://stashdb.org/graphql",
    ]);
    expect(inputFor(container, "https://stashdb.org/graphql").value).toBe("45");
    expect(inputFor(container, "https://javstash.org/graphql").value).toBe("");
  });

  it("shows each source's Stash limit as the blank-field placeholder", () => {
    const container = open();
    expect(
      inputFor(container, "https://stashdb.org/graphql").placeholder
    ).toContain("60");
    expect(
      inputFor(container, "https://javstash.org/graphql").placeholder
    ).toContain("240");
  });

  it("saves the edited limits and drops cleared ones", () => {
    const container = open(
      JSON.stringify({ "https://stashdb.org/graphql": 45 })
    );
    fireEvent.change(inputFor(container, "https://javstash.org/graphql"), {
      target: { value: "30" },
    });
    fireEvent.change(inputFor(container, "https://stashdb.org/graphql"), {
      target: { value: "" },
    });
    fireEvent.click(saveButton(container));

    expect(saved).toEqual([{ "https://javstash.org/graphql": 30 }]);
  });

  it("refuses to save an invalid field", () => {
    const container = open();
    fireEvent.change(inputFor(container, "https://javstash.org/graphql"), {
      target: { value: "0" },
    });
    expect(saveButton(container).disabled).toBe(true);
    expect(container.querySelector(".sdl-rate-error")).not.toBeNull();
    fireEvent.click(saveButton(container));
    expect(saved).toEqual([]);
  });

  it("shows the combined-rate note after the hint", () => {
    const container = open();
    const intro = container.querySelector(".modal-body p");
    expect(intro?.textContent).toContain(
      t("sdl.settings.plugin.source.rateLimit.hint")
    );
    expect(intro?.textContent).toContain(
      t("sdl.settings.plugin.source.rateLimit.note")
    );
    expect(intro?.textContent).toContain(
      t("sdl.settings.plugin.source.rateLimit.note.rest")
    );
    const link = intro?.querySelector("a");
    expect(link?.textContent).toBe(
      t("sdl.settings.plugin.source.rateLimit.note.link")
    );
    expect(link?.getAttribute("href")).toBe(
      "https://discourse.stashapp.cc/t/rules-for-api-access/21336"
    );
    expect(intro?.textContent).not.toContain("https://");
  });
});
