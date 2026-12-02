// @vitest-environment jsdom
/**
 * The performers view's filter model: the scenes stack with a performer's
 * criterion set. The quick buttons and the dialog/sidebar both write the
 * criteria, so the model is the one place the filter lives.
 */
import { describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import {
  defaultPerformerCriteria,
  GENDER_VALUES,
  genderBucketOf,
  genderValuesOf,
  libraryIncludedOf,
  PerformerListFilterOptions,
  performerFilterFromPage,
  performerFilterInput,
  setGenderFilter,
  setLibraryFilter,
  splitPerformerFilter,
} from "@/features/discover/data/performer-filter";
import {
  DateCriterionOption,
  NumberCriterionOption,
} from "@/native/filter/criterion";

setLocale("");

const NAME = JSON.stringify({
  type: "name",
  modifier: "INCLUDES",
  value: "ali",
});

function model(criteria: string[] = []) {
  return performerFilterFromPage({
    criteria,
    search: "x",
    perPage: 20,
    sort: "name",
  });
}

describe("the performer filter model", () => {
  it("keeps the criteria the address names", () => {
    const split = splitPerformerFilter(model([NAME]));
    expect(split.criteria).toEqual([NAME]);
    expect(split.search).toBe("x");
    expect(split.perPage).toBe(20);
  });

  it("writes the criteria in the request the store reads", () => {
    expect(performerFilterInput([NAME])).toEqual({
      name: { value: "ali", modifier: "INCLUDES" },
    });
    expect(performerFilterInput([])).toBeUndefined();
  });

  it("offers the source profile's criteria in native Stash's shapes", () => {
    const options = PerformerListFilterOptions.criterionOptions;
    const types = options.map((option) => option.type);
    for (const type of [
      "disambiguation",
      "ethnicity",
      "hair_color",
      "eye_color",
      "measurements",
      "fake_tits",
      "tattoos",
      "piercings",
      "height_cm",
      "career_start",
      "career_end",
      "death_date",
      "death_year",
    ]) {
      expect(types).toContain(type);
    }

    // Native draws height under the "height" message id and gives a plain
    // number criterion the null modifiers.
    const height = options.find((option) => option.type === "height_cm");
    expect(height?.messageID).toBe("height");
    expect(height).toBeInstanceOf(NumberCriterionOption);
    if (height instanceof NumberCriterionOption) {
      expect(height.modifierOptions).toContain("IS_NULL");
    }

    const career = options.find((option) => option.type === "career_start");
    expect(career).toBeInstanceOf(DateCriterionOption);
  });

  it("carries the profile criteria in the request the store reads", () => {
    const criteria = [
      JSON.stringify({
        type: "ethnicity",
        modifier: "EQUALS",
        value: "Asian",
      }),
      JSON.stringify({
        type: "height_cm",
        modifier: "GREATER_THAN",
        value: 150,
      }),
      JSON.stringify({
        type: "career_start",
        modifier: "BETWEEN",
        value: { value: "2005-01-01", value2: "2012-12-31" },
      }),
    ];
    expect(performerFilterInput(criteria)).toEqual({
      ethnicity: { value: "Asian", modifier: "EQUALS" },
      height_cm: {
        value: 150,
        value2: undefined,
        modifier: "GREATER_THAN",
      },
      career_start: {
        value: "2005-01-01",
        value2: "2012-12-31",
        modifier: "BETWEEN",
      },
    });
  });

  it("builds the saved preferences' criteria for a new list tab", () => {
    const parsed = defaultPerformerCriteria({
      perfGender: "female",
      perfTrans: false,
      perfLib: false,
    }).map((value) => JSON.parse(value));
    expect(parsed).toContainEqual({
      type: "gender",
      modifier: "INCLUDES",
      value: ["Female"],
    });
    expect(parsed).toContainEqual({
      type: "library",
      modifier: "INCLUDES",
      value: ["remote"],
    });
    expect(parsed).toContainEqual({
      type: "released",
      modifier: "INCLUDES",
      value: ["released"],
    });
    expect(parsed).toContainEqual({
      type: "scene_state",
      modifier: "INCLUDES",
      value: ["normal"],
    });

    const defaults = defaultPerformerCriteria({
      perfGender: "both",
      perfTrans: true,
      perfLib: true,
    }).map((value) => JSON.parse(value));
    // The release window and the library set are criteria even when the
    // rest is natural.
    expect(defaults).toContainEqual({
      type: "released",
      modifier: "INCLUDES",
      value: ["released"],
    });
    // Both places is the absence of the library criterion.
    expect(defaults.some((criterion) => criterion.type === "library")).toBe(
      false
    );
    expect(defaults).toContainEqual({
      type: "scene_state",
      modifier: "INCLUDES",
      value: ["normal"],
    });
    expect(
      defaultPerformerCriteria(
        { perfGender: "both", perfTrans: true, perfLib: false },
        { libraryLocked: true }
      ).map((value) => JSON.parse(value))
    ).toContainEqual({
      type: "released",
      modifier: "INCLUDES",
      value: ["released"],
    });
    const upcoming = defaultPerformerCriteria(
      { perfGender: "both", perfTrans: true, perfLib: true },
      { includeUpcoming: true, sceneState: "wanted" }
    ).map((value) => JSON.parse(value));
    // No release criterion is both ends of the window.
    expect(upcoming.some((criterion) => criterion.type === "released")).toBe(
      false
    );
    expect(upcoming).toContainEqual({
      type: "scene_state",
      modifier: "INCLUDES",
      value: ["wanted"],
    });
  });

  it("carries the state selection the injected filter writes", () => {
    const both = [
      JSON.stringify({
        type: "status",
        modifier: "",
        included: ["subscribed"],
        excluded: ["ignored"],
      }),
    ];
    expect(performerFilterInput(both)).toEqual({
      status: { modifier: "", value: ["subscribed"], excluded: ["ignored"] },
    });
    const encoded = splitPerformerFilter(model(both)).criteria[0] ?? "";
    expect(JSON.parse(encoded)).toEqual({
      type: "status",
      modifier: "",
      included: ["subscribed"],
      excluded: ["ignored"],
    });
    expect(
      performerFilterInput([
        JSON.stringify({
          type: "status",
          modifier: "any",
          included: [],
          excluded: [],
        }),
      ])
    ).toEqual({
      status: { modifier: "any", value: [], excluded: [] },
    });
  });

  it("reads a status criterion saved before the selection shape", () => {
    const legacy = [
      JSON.stringify({
        type: "status",
        modifier: "EQUALS",
        value: "subscribed",
      }),
    ];
    expect(performerFilterInput(legacy)).toEqual({
      status: { modifier: "", value: ["subscribed"], excluded: [] },
    });
  });

  it("maps the quick buttons' bucket to the gender criterion", () => {
    expect(genderValuesOf("female", false)).toEqual(["Female"]);
    expect(genderValuesOf("male", true)).toEqual(["Male", "Transgender Male"]);
    expect(genderValuesOf("both", true).sort()).toEqual(
      [...GENDER_VALUES].sort()
    );
    expect(genderBucketOf(["Male"])).toEqual({ gender: "male", trans: false });
    expect(genderBucketOf(["Female", "Transgender Female"])).toEqual({
      gender: "female",
      trans: true,
    });
    expect(genderBucketOf([...GENDER_VALUES])).toEqual({
      gender: "both",
      trans: true,
    });
  });

  it("sets and clears the gender criterion from the buttons", () => {
    const narrowed = setGenderFilter(model(), "male", false);
    const criterion = narrowed.criteria.find(
      (entry) => entry.criterionOption.type === "gender"
    );
    expect(criterion?.toQueryParams()).toMatchObject({ value: ["Male"] });
    expect(libraryIncludedOf(model())).toBe(true);
    expect(
      setGenderFilter(narrowed, "both", true).criteria.some(
        (entry) => entry.criterionOption.type === "gender"
      )
    ).toBe(false);
  });

  it("sets and clears the library criterion from the button", () => {
    const excluded = setLibraryFilter(model(), false);
    expect(libraryIncludedOf(excluded)).toBe(false);
    expect(libraryIncludedOf(setLibraryFilter(excluded, true))).toBe(true);
  });
});
