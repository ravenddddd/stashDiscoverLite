// @vitest-environment jsdom
/**
 * The performers view's filter model: the films stack with a performer's
 * criterion set. The quick buttons and the dialog/sidebar both write the
 * criteria, so the model is the one place the filter lives.
 */
import { describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import {
  GENDER_VALUES,
  genderBucketOf,
  genderValuesOf,
  libraryIncludedOf,
  performerFilterFromPage,
  performerFilterInput,
  setGenderFilter,
  setLibraryFilter,
  splitPerformerFilter,
} from "@/features/discover/data/performer-filter";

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
