/**
 * The scraper table's two small state machines, apart from its rendering.
 *
 * `checkState` decides what a check column says, and `routeOf` decides what
 * the route column says; both have precedence rules worth pinning without
 * mounting the card.
 */
import { describe, expect, it } from "vitest";
import { checkState, routeOf } from "@/features/settings/scrapers-state";
import type { HostVerdict } from "@/stores/scraper-network";

const OK: HostVerdict = { ok: true, at: 1 };
const BAD: HostVerdict = { ok: false, at: 1 };

describe("checkState", () => {
  it("outranks a stored answer while the check runs", () => {
    expect(checkState(true, undefined)).toBe("checking");
    expect(checkState(true, OK)).toBe("checking");
    expect(checkState(true, BAD)).toBe("checking");
  });

  it("reads the stored answer when idle", () => {
    expect(checkState(false, undefined)).toBe("unchecked");
    expect(checkState(false, OK)).toBe("reachable");
    expect(checkState(false, BAD)).toBe("blocked");
  });
});

describe("routeOf", () => {
  const auto = { auto: true, cacheRoute: false, directRoute: false };

  it("names the browser when an auto rule is reachable", () => {
    expect(routeOf({ ...auto, verdict: OK })).toBe("browser");
  });

  it("hands a blocked auto rule to the cache", () => {
    expect(routeOf({ ...auto, verdict: BAD })).toBe("cache");
  });

  it("ends forced-direct at a blocked browser", () => {
    expect(routeOf({ ...auto, directRoute: true, verdict: BAD })).toBe(
      "unavailable"
    );
    expect(routeOf({ ...auto, directRoute: true, verdict: OK })).toBe(
      "browser"
    );
  });

  it("sends cache-only rules and the cache route through the cache", () => {
    expect(routeOf({ ...auto, auto: false })).toBe("cache");
    expect(routeOf({ ...auto, cacheRoute: true })).toBe("cache");
  });

  it("calls the cache unavailable once the backend check failed", () => {
    expect(routeOf({ ...auto, auto: false, backendVerdict: BAD })).toBe(
      "unavailable"
    );
    expect(routeOf({ ...auto, auto: false, backendVerdict: OK })).toBe("cache");
  });

  it("names no route before the browser check runs", () => {
    expect(routeOf(auto)).toBe("unavailable");
  });
});
