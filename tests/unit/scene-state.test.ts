import { describe, expect, it } from "vitest";
import {
  nextSceneState,
  resolveSceneState,
  sceneStateFromSearch,
  sceneStateQuery,
  withSceneStateParam,
} from "@/config/scene-state";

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

  it("falls back to normal for a page", () => {
    expect(resolveSceneState("?state=wanted")).toBe("wanted");
    expect(resolveSceneState("?p=2")).toBe("normal");
  });

  it("cycles normal → wanted → ignored → normal", () => {
    expect(nextSceneState("normal")).toBe("wanted");
    expect(nextSceneState("wanted")).toBe("ignored");
    expect(nextSceneState("ignored")).toBe("normal");
  });

  it("writes the parameter, and drops it in the normal state", () => {
    expect(withSceneStateParam("/x?p=2", "wanted")).toBe("/x?p=2&state=wanted");
    expect(withSceneStateParam("/x?p=2&state=wanted", "ignored")).toBe(
      "/x?p=2&state=ignored"
    );
    expect(withSceneStateParam("/x?p=2&state=ignored", "normal")).toBe(
      "/x?p=2"
    );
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
