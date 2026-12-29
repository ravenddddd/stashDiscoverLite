import { beforeEach, describe, expect, it } from "vitest";
import type { EntityWorkItem } from "@/data/entity-works";
import {
  decisionStateOfItem,
  filterItemsBySceneState,
  sceneStateKeyOf,
  sceneStateSetOf,
} from "@/features/filter/decision-visibility";
import { filterFromPage } from "@/features/filter/host";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import { useDecisions } from "@/stores/decisions";

const ENDPOINT = "https://box.test/graphql";

function item(id: string, state?: "normal" | "wanted" | "hidden") {
  return {
    endpoint: ENDPOINT,
    box: { endpoint: ENDPOINT, name: "Box" },
    scene: { id },
    state,
  } as unknown as EntityWorkItem;
}

function model(values: string[]) {
  return filterFromPage(
    {
      criteria: [
        JSON.stringify({
          type: "scene_state",
          modifier: "INCLUDES",
          value: values,
        }),
      ],
    },
    FilmListFilterOptions
  );
}

beforeEach(() => {
  useDecisions.setState({ decisions: new Map(), loaded: true });
});

describe("the shared decision visibility", () => {
  it("reads the whole scene_state criterion", () => {
    expect(sceneStateKeyOf(model(["wanted", "hidden"]))).toBe("hidden,wanted");
    expect([...(sceneStateSetOf(model(["wanted", "hidden"])) ?? [])]).toEqual([
      "wanted",
      "hidden",
    ]);
  });

  it("treats an unknown or absent state criterion as every state", () => {
    expect(sceneStateSetOf(model(["future"]))).toBeNull();
    expect(sceneStateSetOf(model([]))).toBeNull();
  });

  it("lets the loaded store override a stale catalog state", () => {
    useDecisions.setState({
      decisions: new Map([[`${ENDPOINT}:s1`, { kind: "hidden", at: 1 }]]),
      loaded: true,
    });
    expect(decisionStateOfItem(item("s1", "normal"))).toBe("hidden");
    expect(decisionStateOfItem(item("s2", "wanted"))).toBe("normal");
    expect(
      filterItemsBySceneState([item("s1"), item("s2")], new Set(["normal"]))
    ).toHaveLength(1);
  });

  it("falls back to the catalog row before the store has loaded", () => {
    useDecisions.setState({ decisions: new Map(), loaded: false });
    expect(decisionStateOfItem(item("s1", "wanted"))).toBe("wanted");
    expect(decisionStateOfItem(item("s2", "hidden"))).toBe("hidden");
  });
});
