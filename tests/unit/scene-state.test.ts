import { describe, expect, it } from "vitest";
import { sceneFilterValues, sceneStateOf } from "@/config/list-preferences";
import { nextSceneState } from "@/config/scene-state";

describe("the tri-state scene filter", () => {
  it("keeps the saved state when another default is toggled", () => {
    const saved = sceneFilterValues({
      sceneFilter: { scene_state: ["hidden"] },
    });
    // The values are the setting's own shape; a toggle writes the other
    // fields back untouched.
    const written = { ...saved, released: [] };
    expect(
      sceneStateOf(sceneFilterValues({ sceneFilter: written }).scene_state)
    ).toBe("hidden");
  });
  it("reads the default from the saved values", () => {
    expect(
      sceneStateOf(
        sceneFilterValues({ sceneFilter: { scene_state: ["hidden"] } })
          .scene_state
      )
    ).toBe("hidden");
    expect(sceneStateOf(sceneFilterValues({}).scene_state)).toBe("normal");
    // The value the setting used before 1.1 still reads as the hidden state.
    expect(
      sceneStateOf(
        sceneFilterValues({ sceneFilter: { scene_state: ["ignored"] } })
          .scene_state
      )
    ).toBe("hidden");
    // No state criterion: every state shows, which the one-value control
    // cannot draw.
    expect(
      sceneStateOf(
        sceneFilterValues({ sceneFilter: { scene_state: [] } }).scene_state
      )
    ).toBeNull();
    // A value the filter does not know is dropped, leaving no state filter.
    expect(
      sceneStateOf(
        sceneFilterValues({ sceneFilter: { scene_state: ["owned"] } })
          .scene_state
      )
    ).toBeNull();
  });

  it("cycles normal → wanted → hidden → normal", () => {
    expect(nextSceneState("normal")).toBe("wanted");
    expect(nextSceneState("wanted")).toBe("hidden");
    expect(nextSceneState("hidden")).toBe("normal");
  });
});
