// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  defaultSceneState,
  effectiveSceneState,
  nextSceneState,
  resolveSceneState,
  sceneStateFromSearch,
  sceneStateQuery,
  sessionSceneState,
  setSessionSceneState,
  withSceneStateParam,
} from "@/config/scene-state";

beforeEach(() => {
  sessionStorage.clear();
});

describe("the tri-state scene filter", () => {
  it("reads the address, and null when it names nothing", () => {
    expect(sceneStateFromSearch("?state=wanted")).toBe("wanted");
    expect(sceneStateFromSearch("?state=ignored")).toBe("ignored");
    expect(sceneStateFromSearch("?state=normal")).toBe("normal");
    expect(sceneStateFromSearch("?p=2")).toBeNull();
    expect(sceneStateFromSearch("")).toBeNull();
    // A value the filter does not know is no value.
    expect(sceneStateFromSearch("?state=owned")).toBeNull();
  });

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

  it("resolves from an address too", () => {
    expect(resolveSceneState({ sceneState: "wanted" }, "?p=2")).toBe("wanted");
    expect(resolveSceneState({ sceneState: "wanted" }, "?state=normal")).toBe(
      "normal"
    );
  });

  it("cycles normal → wanted → ignored → normal", () => {
    expect(nextSceneState("normal")).toBe("wanted");
    expect(nextSceneState("wanted")).toBe("ignored");
    expect(nextSceneState("ignored")).toBe("normal");
  });

  it("writes the parameter, and drops it for a null page layer", () => {
    expect(withSceneStateParam("/x?p=2", "wanted")).toBe("/x?p=2&state=wanted");
    expect(withSceneStateParam("/x?p=2&state=wanted", "ignored")).toBe(
      "/x?p=2&state=ignored"
    );
    // An explicit normal is written: it differs from "follow the session and
    // the default".
    expect(withSceneStateParam("/x?p=2&state=ignored", "normal")).toBe(
      "/x?p=2&state=normal"
    );
    expect(withSceneStateParam("/x?p=2&state=ignored", null)).toBe("/x?p=2");
    // The hash is kept where it was.
    expect(withSceneStateParam("/x#top", "ignored")).toBe(
      "/x?state=ignored#top"
    );
  });

  it("turns a state into the read's flags", () => {
    expect(sceneStateQuery("normal")).toEqual({ excludeWanted: true });
    expect(sceneStateQuery("wanted")).toEqual({ onlyWanted: true });
    expect(sceneStateQuery("ignored")).toEqual({
      onlyIgnored: true,
      includeIgnored: true,
    });
  });
});
