// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { ListFilterModel } from "@/native/models/list-filter/filter";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import { PerformerListFilterOptions } from "@/features/filter/performers/model";
import {
  setLibraryValues,
  setMultiValues,
  setReleasedValues,
  setSceneStateValues,
} from "@/features/filter/criteria";
import {
  genderShape,
  ownedShape,
  performerLibraryShape,
  releasedShape,
  sceneStateShape,
  useQuickValue,
} from "@/features/filter/quick";
import { CriterionModifier } from "@/native/models/list-filter/types";
import type { MultiStringCriterion } from "@/native/models/list-filter/criteria/criterion";

function sceneModel(): ListFilterModel {
  return new ListFilterModel(FilmListFilterOptions);
}

function performerModel(): ListFilterModel {
  return new ListFilterModel(PerformerListFilterOptions);
}

describe("the quick controls' shapes", () => {
  it("draws exactly one scene state", () => {
    // A seeded list with no criterion shows every state: the control cannot
    // draw that as one value, so it freezes on the saved default.
    expect(sceneStateShape(sceneModel(), "normal", true)).toEqual({
      value: "normal",
      representable: false,
    });
    expect(sceneStateShape(sceneModel(), "normal", false)).toEqual({
      value: "normal",
      representable: true,
    });
    expect(
      sceneStateShape(setSceneStateValues(sceneModel(), []), "normal", true)
    ).toEqual({ value: "normal", representable: false });
    expect(
      sceneStateShape(
        setSceneStateValues(sceneModel(), ["wanted"]),
        "normal",
        true
      )
    ).toEqual({ value: "wanted", representable: true });
    expect(
      sceneStateShape(
        setSceneStateValues(sceneModel(), ["wanted", "ignored"]),
        "normal",
        true
      )
    ).toEqual({ value: "wanted", representable: false });
  });

  it("freezes the released switch on an upcoming-only window", () => {
    expect(
      releasedShape(setReleasedValues(sceneModel(), ["released"]))
    ).toEqual({ value: true, representable: true });
    expect(
      releasedShape(setReleasedValues(sceneModel(), ["released", "upcoming"]))
    ).toEqual({ value: false, representable: true });
    expect(
      releasedShape(setReleasedValues(sceneModel(), ["upcoming"]))
    ).toEqual({ value: false, representable: false });
  });

  it("freezes the owned switch on an owned-only list", () => {
    expect(ownedShape(setLibraryValues(sceneModel(), ["missing"]))).toEqual({
      value: false,
      representable: true,
    });
    expect(ownedShape(setLibraryValues(sceneModel(), ["owned"]))).toEqual({
      value: true,
      representable: false,
    });
  });

  it("draws the six gender buckets", () => {
    expect(
      genderShape(setMultiValues(performerModel(), "gender", ["Female"]))
    ).toEqual({
      value: { gender: "female", trans: false },
      representable: true,
    });
    expect(
      genderShape(
        setMultiValues(performerModel(), "gender", [
          "Female",
          "Transgender Female",
        ])
      )
    ).toEqual({
      value: { gender: "female", trans: true },
      representable: true,
    });
    expect(
      genderShape(
        setMultiValues(performerModel(), "gender", [
          "Female",
          "Transgender Male",
        ])
      )
    ).toEqual({
      value: { gender: "both", trans: true },
      representable: false,
    });
  });

  it("freezes a gender shape the two buttons cannot express", () => {
    const model = new ListFilterModel(PerformerListFilterOptions);
    const criterion = model.makeCriterion("gender") as MultiStringCriterion;
    criterion.modifier = CriterionModifier.Excludes;
    criterion.value = ["Female"];
    model.criteria = [criterion];
    expect(genderShape(model)).toEqual({
      value: { gender: "female", trans: false },
      representable: false,
    });
  });

  it("freezes the performer library switch on a local-only list", () => {
    expect(
      performerLibraryShape(
        setMultiValues(performerModel(), "library", ["remote"])
      )
    ).toEqual({ value: false, representable: true });
    expect(
      performerLibraryShape(
        setMultiValues(performerModel(), "library", ["local"])
      )
    ).toEqual({ value: true, representable: false });
  });
});

describe("the quick control's remembered value", () => {
  it("keeps the last drawable value while frozen", () => {
    const { result, rerender } = renderHook(
      (props: {
        shape: { value: string; representable: boolean };
        fallback: string;
      }) => useQuickValue(props.shape, props.fallback),
      {
        initialProps: {
          shape: { value: "wanted", representable: true },
          fallback: "normal",
        },
      }
    );
    expect(result.current).toEqual({ value: "wanted", frozen: false });

    rerender({
      shape: { value: "wanted", representable: false },
      fallback: "normal",
    });
    expect(result.current).toEqual({ value: "wanted", frozen: true });

    rerender({
      shape: { value: "ignored", representable: false },
      fallback: "normal",
    });
    expect(result.current).toEqual({ value: "wanted", frozen: true });
  });

  it("falls back to the saved default on a first frozen paint", () => {
    const { result } = renderHook(() =>
      useQuickValue({ value: "wanted", representable: false }, "normal")
    );
    expect(result.current).toEqual({ value: "normal", frozen: true });
  });
});
