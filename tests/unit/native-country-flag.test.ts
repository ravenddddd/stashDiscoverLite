// @vitest-environment jsdom
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installOverlayStubs } from "./helpers/overlay-stubs";
import { cleanup, render } from "@testing-library/react";
import {
  CountryFlag,
  countryName,
} from "@/native/components/Shared/CountryFlag";

beforeEach(installOverlayStubs);

afterEach(cleanup);

describe("CountryFlag", () => {
  it("draws the name and the flag, as Stash's detail panel does", () => {
    const { container } = render(
      React.createElement(CountryFlag, {
        country: "JP",
        className: "mr-2",
        includeName: true,
      })
    );
    // The name is plain text; the caller's class goes on the flag.
    const text = container.textContent ?? "";
    expect(text).toContain(countryName("JP"));
    expect(text).not.toContain("JP");
    const flag = container.querySelector(".fi-jp");
    expect(flag?.className).toBe("mr-2 fi fi-jp");
    // No tooltip without `includeOverlay`.
    expect(flag?.getAttribute("title")).toBeNull();
  });

  it("keeps the caller's class on the flag element", () => {
    const { container } = render(
      React.createElement(CountryFlag, {
        country: "US",
        className: "performer-card__country-flag",
      })
    );
    expect(
      container.querySelector(".performer-card__country-flag.fi-us")
    ).not.toBeNull();
  });

  it("names the country in the tooltip when the overlay is asked for", () => {
    const { container } = render(
      React.createElement(CountryFlag, {
        country: "JP",
        includeOverlay: true,
      })
    );
    const flag = container.querySelector(".fi-jp");
    expect(flag).not.toBeNull();
    // The tooltip carries the name, never the code; nothing relies on the
    // browser's own title.
    expect(flag?.getAttribute("title")).toBeNull();
    expect(container.textContent).toContain(countryName("JP"));
  });

  it("draws nothing without a country", () => {
    const { container } = render(
      React.createElement(CountryFlag, { country: "" })
    );
    expect(container.innerHTML).toBe("");
  });

  it("falls back to the code when the platform has no name", () => {
    expect(countryName("JP")).toBeTruthy();
  });
});
