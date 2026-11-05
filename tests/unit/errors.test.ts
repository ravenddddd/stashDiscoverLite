import { describe, expect, it } from "vitest";
import { boxErrText, sdrError } from "../../src/lib/errors";

describe("sdrError", () => {
  it("carries its kind", () => {
    expect(sdrError("timeout", "slow").sdrKind).toBe("timeout");
    expect(sdrError("ratelimit").message).toBe("");
  });
});

describe("boxErrText", () => {
  it("reads the catalog in the requested locale", () => {
    expect(boxErrText("timeout", "zh-Hans")).toBe("请求超时");
    expect(boxErrText("timeout", "zh-Hant")).toBe("請求逾時");
    expect(boxErrText("timeout", "ja")).toBe("タイムアウトしました");
    expect(boxErrText("timeout", "en")).toBe("Timed out");
  });

  it("falls back to unknown for a kind it does not know", () => {
    expect(boxErrText("something-new", "en")).toBe("Unknown error");
  });
});
