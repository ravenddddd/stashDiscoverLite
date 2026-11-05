import { describe, expect, it } from "vitest";
import { suiteTheme } from "@/discover/theme";

const T = suiteTheme({});

const DARK_SAMPLE = {
  bg: "#100F0F",
  text: "#CECDC3",
  surface: "#282726",
  muted: "#878580",
  primary: "#DA702C",
};

const LIGHT_SAMPLE = {
  bg: "#FFFFFF",
  text: "#1C2127",
  surface: "#F2F2F2",
  border: "#D0D0D0",
  muted: "#6F6E69",
  primary: "#D0A215",
};

describe("colour parsing", () => {
  it("accepts hex in every length CSS allows", () => {
    expect(T.parse("#fff")).toEqual([255, 255, 255, 1]);
    expect(T.parse("#ffff")).toEqual([255, 255, 255, 1]);
    expect(T.parse("#123456")).toEqual([18, 52, 86, 1]);
    expect(T.parse("#12345680")?.[3]).toBeCloseTo(128 / 255);
  });

  it("accepts rgb, rgba and color(srgb)", () => {
    expect(T.parse("rgb(1, 2, 3)")).toEqual([1, 2, 3, 1]);
    expect(T.parse("rgba(10%, 50%, 100%, 0.5)")?.[0]).toBeCloseTo(25.5);
    expect(T.parse("color(srgb 0.5 0 1 / 0.25)")).toEqual([
      127.5, 0, 255, 0.25,
    ]);
  });

  it("treats transparent as a zero colour and rejects the rest", () => {
    expect(T.parse("transparent")).toEqual([0, 0, 0, 0]);
    expect(T.parse("not a colour")).toBeNull();
    expect(T.parse("")).toBeNull();
  });

  it("round-trips through hex and mixes two colours", () => {
    expect(T.hex([18, 52, 86, 1])).toBe("#123456");
    expect(T.hex("nope")).toBeNull();
    expect(T.mix("#000000", "#FFFFFF", 0.5)).toBe("#808080");
  });
});

describe("derive", () => {
  it("keeps text readable against the background", () => {
    for (const sample of [DARK_SAMPLE, LIGHT_SAMPLE]) {
      const t = T.derive(sample);
      expect(T.contrast(t.tx!, t.bg!)).toBeGreaterThanOrEqual(4.5);
      expect(T.contrast(t.tx2!, t.ui!)).toBeGreaterThanOrEqual(4.5);
      expect(T.contrast(t.tx2!, t.bg!)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("defines every semantic hue", () => {
    const t = T.derive(DARK_SAMPLE);
    for (const hue of Object.keys(T.HUES)) {
      expect(t[hue], hue).toBeTruthy();
      expect(t[`${hue}-d`], hue).toBeTruthy();
      expect(t[`${hue}-tx`], hue).toBeTruthy();
      expect(t[`${hue}-l`], hue).toBeTruthy();
    }
    expect(t["acc-d"]).toBeTruthy();
    expect(t["acc-l"]).toBeTruthy();
    expect(t["acc-tx"]).toBeTruthy();
  });

  it("fits the accent on the surface and falls back when it is nearly black", () => {
    // A black primary in a light theme fits down to black, which would make
    // primary buttons black — the orange fallback takes over.
    const light = T.derive({ ...LIGHT_SAMPLE, primary: "#000000" });
    expect(light.acc).toBe(light.or);

    // In a dark theme the same primary is fitted up toward white instead.
    const dark = T.derive({ ...DARK_SAMPLE, primary: "#000000" });
    expect(T.contrast(dark.acc!, dark.ui!)).toBeGreaterThanOrEqual(3);
  });

  it("is deterministic", () => {
    expect(T.derive(DARK_SAMPLE)).toEqual(T.derive(DARK_SAMPLE));
  });
});

describe("tokensCss", () => {
  it("writes every token under the given scope", () => {
    const t = T.derive(DARK_SAMPLE);
    const css = T.tokensCss(t, "dark", ".sdr-dp-page");
    expect(css.startsWith(".sdr-dp-page {")).toBe(true);
    expect(css).toContain("--sdr-sx-bg:");
    expect(css).toContain("--sdr-sx-scheme: dark;");
    expect(css).toContain("--sdr-sx-k: 1;");
  });

  it("scales the shadows down in light mode and marks the scheme", () => {
    const t = T.derive(LIGHT_SAMPLE);
    const css = T.tokensCss(t, "light");
    expect(css.startsWith(":root {")).toBe(true);
    expect(css).toContain("--sdr-sx-scheme: light;");
    expect(css).toContain("--sdr-sx-k: 0.3;");
  });
});
