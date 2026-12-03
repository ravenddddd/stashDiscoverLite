// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  defaultSceneState,
  effectiveSceneState,
  nextSceneState,
  sessionSceneState,
  setSessionSceneState,
} from "@/config/scene-state";

beforeEach(() => {
  sessionStorage.clear();
});

describe("the tri-state scene filter", () => {
  it("keeps this tab's pick, and drops it on null", () => {
    expect(sessionSceneState()).toBeNull();
    setSessionSceneState("wanted");
    expect(sessionSceneState()).toBe("wanted");
    setSessionSceneState(null);
    expect(sessionSceneState()).toBeNull();
  });

  it("reads the default from the setting", () => {
    expect(defaultSceneState({ sceneState: "ignored" })).toBe("ignored");
    expect(defaultSceneState({ sceneState: "normal" })).toBe("normal");
    expect(defaultSceneState({})).toBe("normal");
    expect(defaultSceneState(null)).toBe("normal");
    // A value the filter does not know falls back to normal.
    expect(defaultSceneState({ sceneState: "owned" })).toBe("normal");
  });

  it("resolves page, then session, then default", () => {
    const settings = { sceneState: "ignored" };
    // The page layer wins outright.
    expect(effectiveSceneState("wanted", settings)).toBe("wanted");
    // The session pick beats the default…
    setSessionSceneState("wanted");
    expect(effectiveSceneState(null, settings)).toBe("wanted");
    // …but one that agrees with the default is dropped, so a later change to
    // the default carries the session along.
    setSessionSceneState("ignored");
    expect(effectiveSceneState(null, settings)).toBe("ignored");
    expect(sessionSceneState()).toBeNull();
    // And with no session, the default answers.
    expect(effectiveSceneState(null, settings)).toBe("ignored");
  });

  it("cycles normal → wanted → ignored → normal", () => {
    expect(nextSceneState("normal")).toBe("wanted");
    expect(nextSceneState("wanted")).toBe("ignored");
    expect(nextSceneState("ignored")).toBe("normal");
  });
});
