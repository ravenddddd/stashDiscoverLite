// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  performerFilterValues,
  savedPerformerShape,
} from "@/config/list-preferences";
import {
  allowedGenders,
  genderBucketOf,
  genderValuesFor,
  performerLibraryIncluded,
  performerLibraryValuesFor,
  nextPerformerGender,
  type PerformerFilter,
} from "@/config/performer-filter";

const both: PerformerFilter = { gender: "both", trans: true, lib: false };
const bothPlain: PerformerFilter = { gender: "both", trans: false, lib: false };
const female: PerformerFilter = { gender: "female", trans: true, lib: false };
const male: PerformerFilter = { gender: "male", trans: false, lib: false };

describe("the gender mapping", () => {
  it("puts the other genders with both + trans", () => {
    expect(allowedGenders(both)).toEqual([
      "FEMALE",
      "MALE",
      "TRANSGENDER_FEMALE",
      "TRANSGENDER_MALE",
      "NON_BINARY",
      "INTERSEX",
    ]);
    expect(allowedGenders(bothPlain)).toEqual(["FEMALE", "MALE"]);
    expect(allowedGenders(female)).toEqual(["FEMALE", "TRANSGENDER_FEMALE"]);
    expect(allowedGenders(male)).toEqual(["MALE"]);
  });

  it("cycles male → female → both", () => {
    expect(nextPerformerGender("male")).toBe("female");
    expect(nextPerformerGender("female")).toBe("both");
    expect(nextPerformerGender("both")).toBe("male");
  });
});

describe("the saved filter", () => {
  it("starts with every gender and the library excluded", () => {
    expect(savedPerformerShape({})).toEqual({
      gender: "both",
      trans: true,
      lib: false,
    });
    expect(performerFilterValues({})).toEqual({
      gender: [],
      library: ["remote"],
    });
  });

  it("reads the saved criteria values", () => {
    const settings = {
      performerFilter: JSON.stringify({
        gender: genderValuesFor("male", false),
        library: performerLibraryValuesFor(false),
      }),
    };
    expect(savedPerformerShape(settings)).toEqual({
      gender: "male",
      trans: false,
      lib: false,
    });
    // The object form is accepted too (a caller that did not stringify).
    expect(
      savedPerformerShape({ performerFilter: { gender: ["Male"] } }).gender
    ).toBe("male");
  });

  it("drops values the current lists do not know", () => {
    expect(
      performerFilterValues({
        performerFilter: JSON.stringify({
          gender: ["Nope"],
          library: ["weird"],
        }),
      })
    ).toEqual({ gender: [], library: [] });
  });

  it("round-trips every bucket", () => {
    const buckets: PerformerFilter["gender"][] = ["male", "female", "both"];
    for (const gender of buckets) {
      for (const trans of [true, false]) {
        const values = genderValuesFor(gender, trans);
        const back = performerFilterValues({
          performerFilter: JSON.stringify({ gender: values }),
        }).gender;
        const shown = back.length
          ? genderBucketOf(back)
          : { gender: "both", trans: true };
        expect(shown).toEqual({ gender, trans });
      }
    }
    expect(performerLibraryIncluded(performerLibraryValuesFor(true))).toBe(
      true
    );
    expect(performerLibraryIncluded(performerLibraryValuesFor(false))).toBe(
      false
    );
  });
});
