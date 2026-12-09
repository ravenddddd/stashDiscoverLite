import { describe, expect, it } from "vitest";
import { sceneFilterValues, sceneStateOf } from "@/config/list-preferences";
import { nextSceneState } from "@/config/scene-state";

describe("the tri-state scene filter", () => {
  it("reads the default from the saved values", () => {
    expect(
      sceneStateOf(
        sceneFilterValues({ sceneFilter: { scene_state: ["ignored"] } }).states
      )
    ).toBe("ignored");
    expect(sceneStateOf(sceneFilterValues({}).states)).toBe("normal");
    // No state criterion: every state shows, which the one-value control
    // cannot draw.
    expect(
      sceneStateOf(
        sceneFilterValues({ sceneFilter: { scene_state: [] } }).states
      )
    ).toBeNull();
    // A value the filter does not know is dropped, leaving no state filter.
    expect(
      sceneStateOf(
        sceneFilterValues({ sceneFilter: { scene_state: ["owned"] } }).states
      )
    ).toBeNull();
  });

  it("cycles normal → wanted → ignored → normal", () => {
    expect(nextSceneState("normal")).toBe("wanted");
    expect(nextSceneState("wanted")).toBe("ignored");
    expect(nextSceneState("ignored")).toBe("normal");
  });
});
