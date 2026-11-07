// @vitest-environment jsdom
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { cleanup, render as renderTree } from "@testing-library/react";
import { installReactDom } from "./helpers/react-dom";
import {
  ageFromBirth,
  countryIso,
  genderLabel,
  PerfHead,
} from "@/discover/views/perf-head";

beforeEach(() => {
  setLocale("");
  installReactDom();
  (window as unknown as { SDR?: unknown }).SDR = {
    cacheImage: (img: HTMLImageElement, url: string) => {
      img.src = url;
    },
  };
});

afterEach(() => {
  cleanup();
});

function mountPerfHead(
  content: HTMLElement,
  props: Record<string, unknown>
): void {
  renderTree(React.createElement(PerfHead, props), { container: content });
}

describe("genderLabel", () => {
  it("names the known values and passes an unknown one through", () => {
    expect(genderLabel("FEMALE")).toBe("Female");
    expect(genderLabel("TRANSGENDER_FEMALE")).toBe("Trans female");
    expect(genderLabel("OTHER")).toBe("OTHER");
    expect(genderLabel(null)).toBe("");
  });

  it("follows the UI language", () => {
    setLocale("zh-CN");
    expect(genderLabel("MALE")).toBe("男");
  });
});

describe("ageFromBirth", () => {
  it("counts whole years", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T12:00:00Z"));
    expect(ageFromBirth("1990-05-01")).toBe(36);
    expect(ageFromBirth("1990-12-01")).toBe(35);
    vi.useRealTimers();
  });

  it("refuses unusable dates", () => {
    expect(ageFromBirth("")).toBeNull();
    expect(ageFromBirth("not a date")).toBeNull();
  });
});

describe("countryIso", () => {
  it("accepts a code or a name", () => {
    expect(countryIso("jp")).toBe("JP");
    expect(countryIso("Japan")).toBe("JP");
    expect(countryIso("Atlantis")).toBe("");
    expect(countryIso(null)).toBe("");
  });
});

describe("PerfHead", () => {
  it("builds the avatar, name and lines", () => {
    const content = document.createElement("div");
    mountPerfHead(content, { name: "A", image: "a.jpg", stat: "9 scenes" });
    expect(content.querySelector(".sdr-dp-pfavatar")?.getAttribute("src")).toBe(
      "a.jpg"
    );
    expect(content.querySelector(".sdr-dp-pfname")?.textContent).toBe("A");
    expect(content.querySelector(".sdr-dp-pfstat")?.textContent).toBe(
      "9 scenes"
    );
    expect(content.querySelector(".sdr-dp-pfflag")).toBeNull();
  });

  it("fills gender, age and birthday with separators", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T12:00:00Z"));
    const content = document.createElement("div");
    mountPerfHead(content, {
      name: "A",
      detail: { gender: "FEMALE", birth_date: "1990-05-01" },
    });
    const line = content.querySelector(".sdr-dp-pfgender");
    // The symbol leads the label, as it always has.
    expect(line?.textContent).toBe("♀Female · 36 y/o · Born 1990-05-01");
    expect(line?.querySelector(".sdr-dp-gm")?.textContent).toBe("♀");
    vi.useRealTimers();
  });

  it("leaves out a missing birth date entirely", () => {
    const content = document.createElement("div");
    mountPerfHead(content, { name: "A", detail: { gender: "MALE" } });
    expect(content.querySelector(".sdr-dp-pfgender")?.textContent).toBe(
      "♂Male"
    );
  });

  it("lists three aliases and counts the rest", () => {
    const content = document.createElement("div");
    mountPerfHead(content, {
      name: "A",
      detail: { alias_list: ["one", "two", "three", "four", "five"] },
    });
    const aliases = content.querySelector(".sdr-dp-pfalias");
    expect(aliases?.textContent).toContain("one / two / three");
    expect(aliases?.querySelector(".sdr-find-badge")?.textContent).toBe("+2");
  });

  it("adds the country flag", () => {
    const content = document.createElement("div");
    mountPerfHead(content, { name: "A", detail: { country: "Japan" } });
    const flag = content.querySelector(".sdr-dp-pfflag");
    expect(flag?.querySelector("img")?.getAttribute("src")).toContain(
      "/jp.png"
    );
    expect((flag as HTMLElement)?.title).toBe("Japan");
  });

  it("ignores an empty profile", () => {
    const content = document.createElement("div");
    mountPerfHead(content, { name: "A", detail: null });
    expect(content.querySelector(".sdr-dp-pfgender")?.textContent).toBe("");
  });

  it("is inert with one image", () => {
    const content = document.createElement("div");
    mountPerfHead(content, {
      name: "A",
      pager: true,
      detail: { images: [{ url: "one" }] },
    });
    expect(content.querySelector(".sdr-dp-pfavatar")?.getAttribute("src")).toBe(
      "one"
    );
    expect(content.querySelector(".sdr-dp-avnav")).toBeNull();
  });

  it("pages through several portraits", async () => {
    const content = document.createElement("div");
    mountPerfHead(content, {
      name: "A",
      pager: true,
      detail: {
        images: [{ url: "one" }, { url: "two" }, { url: "one" }],
      },
    });
    const next = content.querySelector(
      ".sdr-dp-avnav.next"
    ) as HTMLButtonElement;
    expect(content.querySelector(".sdr-dp-avcount")?.textContent).toBe("1/2");
    await act(async () => {
      next.click();
    });
    expect(content.querySelector(".sdr-dp-pfavatar")?.getAttribute("src")).toBe(
      "two"
    );
    expect(content.querySelector(".sdr-dp-avcount")?.textContent).toBe("2/2");
    expect(next.disabled).toBe(true);
  });
});
