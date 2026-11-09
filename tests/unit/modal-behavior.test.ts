// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { afterDecision, setAfterDecision } from "@/config/modal-behavior";

beforeEach(() => {
  localStorage.clear();
});

describe("the scene dialog's after-decision behaviour", () => {
  it("closes by default", () => {
    expect(afterDecision()).toBe("close");
  });

  it("remembers the chosen behaviour", () => {
    setAfterDecision("next");
    expect(afterDecision()).toBe("next");
    setAfterDecision("stay");
    expect(afterDecision()).toBe("stay");
    setAfterDecision("close");
    expect(afterDecision()).toBe("close");
  });

  it("falls back to closing when the stored value is unknown", () => {
    localStorage.setItem("SDR:modalAfter", "explode");
    expect(afterDecision()).toBe("close");
  });
});
