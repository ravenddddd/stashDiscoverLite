import { describe, expect, it } from "vitest";
import { computeResultViewState, panelVariant } from "../../src/lib/view-state";

describe("panelVariant", () => {
  it("maps loading and idle to the loading panel", () => {
    expect(panelVariant("loading")).toBe("loading");
    expect(panelVariant("idle")).toBe("loading");
  });

  it("maps source problems to the warning panel", () => {
    expect(panelVariant("net-fail")).toBe("warn");
    expect(panelVariant("no-box")).toBe("warn");
    expect(panelVariant("no-ids")).toBe("warn");
  });

  it("maps a fatal load to the danger panel", () => {
    expect(panelVariant("fatal")).toBe("danger");
  });

  it("gives everything else the neutral panel", () => {
    expect(panelVariant("empty")).toBe("neutral");
    expect(panelVariant("no-match")).toBe("neutral");
    expect(panelVariant("content")).toBe("neutral");
  });
});

describe("computeResultViewState", () => {
  const boxes = [{ endpoint: "a" }, { endpoint: "b" }];

  it("shows content whenever anything was found", () => {
    expect(
      computeResultViewState({
        count: 1,
        boxes,
        status: { a: { ok: false }, b: { ok: false } },
      })
    ).toBe("content");
  });

  it("shows a network failure when every queried source failed", () => {
    expect(
      computeResultViewState({
        count: 0,
        boxes,
        status: { a: { ok: false, kind: "timeout" }, b: { ok: false } },
      })
    ).toBe("net-fail");
  });

  it("shows empty when at least one source is healthy", () => {
    expect(
      computeResultViewState({
        count: 0,
        boxes,
        status: { a: { ok: false }, b: { ok: true } },
      })
    ).toBe("empty");
  });

  it("does not treat an unreported source as a failure", () => {
    expect(
      computeResultViewState({
        count: 0,
        boxes,
        status: { a: { ok: false } },
      })
    ).toBe("empty");
  });

  it("shows empty when no source was queried", () => {
    expect(computeResultViewState({ count: 0, boxes: [], status: {} })).toBe(
      "empty"
    );
  });
});
