// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import {
  ageFromBirth,
  buildAvatarPager,
  buildPerfHead,
  countryIso,
  fillPerfDetail,
  genderLabel,
} from "@/discover/views/perf-head";

beforeEach(() => {
  setLocale("");
  (window as unknown as { SDR?: unknown }).SDR = {
    cacheImage: (img: HTMLImageElement, url: string) => {
      img.src = url;
    },
  };
});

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

describe("buildPerfHead", () => {
  it("builds the avatar, name and lines", () => {
    const parts = buildPerfHead({
      name: "A",
      image: "a.jpg",
      stat: "9 scenes",
    });
    expect(parts.avatar.getAttribute("src")).toBe("a.jpg");
    expect(parts.head.querySelector(".sdr-dp-pfname")?.textContent).toBe("A");
    expect(parts.statLine.textContent).toBe("9 scenes");
    expect(parts.flag.style.display).toBe("none");
  });
});

describe("fillPerfDetail", () => {
  it("fills gender, age and birthday with separators", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-07T12:00:00Z"));
    const parts = buildPerfHead({ name: "A" });
    fillPerfDetail(parts, { gender: "FEMALE", birth_date: "1990-05-01" });
    // The symbol leads the label, as it always has.
    expect(parts.genderLine.textContent).toBe(
      "♀Female · 36 y/o · Born 1990-05-01"
    );
    expect(parts.genderLine.querySelector(".sdr-dp-gm")?.textContent).toBe("♀");
    vi.useRealTimers();
  });

  it("leaves out a missing birth date entirely", () => {
    const parts = buildPerfHead({ name: "A" });
    fillPerfDetail(parts, { gender: "MALE" });
    expect(parts.genderLine.textContent).toBe("♂Male");
  });

  it("lists three aliases and counts the rest", () => {
    const parts = buildPerfHead({ name: "A" });
    fillPerfDetail(parts, {
      alias_list: ["one", "two", "three", "four", "five"],
    });
    expect(parts.aliasLine.textContent).toContain("one / two / three");
    expect(parts.aliasLine.querySelector(".sdr-find-badge")?.textContent).toBe(
      "+2"
    );
  });

  it("adds the country flag", () => {
    const parts = buildPerfHead({ name: "A" });
    fillPerfDetail(parts, { country: "Japan" });
    expect(parts.flag.style.display).toBe("");
    expect(parts.flag.querySelector("img")?.getAttribute("src")).toContain(
      "/jp.png"
    );
    expect(parts.flag.title).toBe("Japan");
  });

  it("ignores an empty profile", () => {
    const parts = buildPerfHead({ name: "A" });
    fillPerfDetail(parts, null);
    expect(parts.genderLine.textContent).toBe("");
  });
});

describe("buildAvatarPager", () => {
  it("is inert with one image", () => {
    const parts = buildPerfHead({ name: "A" });
    const pager = buildAvatarPager(parts, [{ url: "one" }]);
    expect(pager).toEqual({ urls: ["one"], idx: 0 });
    expect(parts.avatar.getAttribute("src")).toBe("one");
    expect(parts.av.querySelector(".sdr-dp-avnav")).toBeNull();
  });

  it("pages and reports the last viewed index", () => {
    const parts = buildPerfHead({ name: "A" });
    const pager = buildAvatarPager(parts, [
      { url: "one" },
      { url: "two" },
      { url: "one" },
    ]);
    expect(pager.urls).toEqual(["one", "two"]);
    const next = parts.av.querySelector(
      ".sdr-dp-avnav.next"
    ) as HTMLButtonElement;
    next.click();
    expect(pager.idx).toBe(1);
    expect(parts.avatar.getAttribute("src")).toBe("two");
    expect(parts.av.querySelector(".sdr-dp-avcount")?.textContent).toBe("2/2");
    expect(next.disabled).toBe(true);
  });
});
