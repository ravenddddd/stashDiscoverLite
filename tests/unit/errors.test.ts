import { describe, expect, it } from "vitest";
import { boxErrText, sdrError } from "@/lib/errors";

describe("sdrError", () => {
  it("carries its kind", () => {
    expect(sdrError("timeout", "slow").sdrKind).toBe("timeout");
    expect(sdrError("ratelimit").message).toBe("");
  });
});

describe("boxErrText", () => {
  it("reads the catalog in the requested locale", () => {
    expect(boxErrText("timeout", "zh-CN")).toBe("请求超时");
    expect(boxErrText("timeout", "zh-TW")).toBe("請求逾時");
    expect(boxErrText("timeout", "ja-JP")).toBe("タイムアウトしました");
    expect(boxErrText("timeout", "en-GB")).toBe("Timed out");
  });

  it("falls back to unknown for a kind it does not know", () => {
    expect(boxErrText("something-new", "en-GB")).toBe("Unknown error");
  });
});
