import { describe, expect, it } from "vitest";
import {
  defaultSceneState,
  effectiveSceneState,
} from "@/config/list-preferences";
import { nextSceneState } from "@/config/scene-state";

describe("the tri-state scene filter", () => {
  it("reads the default from the setting", () => {
    expect(defaultSceneState({ sceneState: "ignored" })).toBe("ignored");
    expect(defaultSceneState({ sceneState: "normal" })).toBe("normal");
    expect(defaultSceneState({})).toBe("normal");
    expect(defaultSceneState(null)).toBe("normal");
    // A value the filter does not know falls back to normal.
    expect(defaultSceneState({ sceneState: "owned" })).toBe("normal");
  });

  it("resolves the page layer, then the default", () => {
    const settings = { sceneState: "ignored" };
    expect(effectiveSceneState("wanted", settings)).toBe("wanted");
    expect(effectiveSceneState(null, settings)).toBe("ignored");
    expect(effectiveSceneState(null, {})).toBe("normal");
  });

  it("cycles normal → wanted → ignored → normal", () => {
    expect(nextSceneState("normal")).toBe("wanted");
    expect(nextSceneState("wanted")).toBe("ignored");
    expect(nextSceneState("ignored")).toBe("normal");
  });
});
