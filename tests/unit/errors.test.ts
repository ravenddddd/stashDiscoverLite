import { describe, expect, it } from "vitest";
import { boxErrText, sdrError } from "../../src/lib/errors";

describe("sdrError", () => {
  it("carries its kind", () => {
    expect(sdrError("timeout", "slow").sdrKind).toBe("timeout");
    expect(sdrError("ratelimit").message).toBe("");
  });
});

describe("boxErrText", () => {
  it("picks the language", () => {
    expect(boxErrText("timeout", true)).toBe("请求超时");
    expect(boxErrText("timeout", false)).toBe("Timed out");
  });

  it("falls back to unknown for a kind it does not know", () => {
    expect(boxErrText("something-new", false)).toBe("Unknown error");
  });
});
