// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  allowedGenders,
  defaultPerformerFilter,
  effectivePerformerFilter,
  genderMatches,
  nextPerformerGender,
  performerFilterFromSearch,
  withPerformerFilterParams,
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

  it("keeps an unknown gender only in the both view", () => {
    expect(genderMatches("FEMALE", female)).toBe(true);
    expect(genderMatches("TRANSGENDER_FEMALE", female)).toBe(true);
    expect(genderMatches("MALE", female)).toBe(false);
    expect(genderMatches("NON_BINARY", bothPlain)).toBe(false);
    expect(genderMatches("NON_BINARY", both)).toBe(true);
    expect(genderMatches("INTERSEX", both)).toBe(true);
    expect(genderMatches(null, both)).toBe(true);
    expect(genderMatches("", both)).toBe(true);
    expect(genderMatches("SOMETHING_NEW", both)).toBe(true);
    expect(genderMatches(null, female)).toBe(false);
  });

  it("cycles male → female → both", () => {
    expect(nextPerformerGender("male")).toBe("female");
    expect(nextPerformerGender("female")).toBe("both");
    expect(nextPerformerGender("both")).toBe("male");
  });
});

describe("the layers", () => {
  it("starts with every gender and the library excluded", () => {
    expect(defaultPerformerFilter({})).toEqual({
      gender: "both",
      trans: true,
      lib: false,
    });
  });

  it("reads the saved defaults, tolerating a junk gender", () => {
    expect(
      defaultPerformerFilter({
        perfGender: "male",
        perfTrans: false,
        perfLib: true,
      })
    ).toEqual({ gender: "male", trans: false, lib: true });
    expect(defaultPerformerFilter({ perfGender: "nope" }).gender).toBe("both");
    // A switched-off trans value can be stored as a string.
    expect(defaultPerformerFilter({ perfTrans: "false" }).trans).toBe(false);
    // An empty value is unset, not "off".
    expect(defaultPerformerFilter({ perfTrans: "" }).trans).toBe(true);
  });

  it("lets the page override each value on its own", () => {
    const settings = {
      perfGender: "female",
      perfTrans: true,
      perfLib: true,
    };
    expect(
      effectivePerformerFilter(
        { gender: "male", trans: null, lib: null },
        settings
      )
    ).toEqual({ gender: "male", trans: true, lib: true });
    expect(
      effectivePerformerFilter(
        { gender: null, trans: false, lib: null },
        settings
      )
    ).toEqual({ gender: "female", trans: false, lib: true });
  });
});

describe("the address", () => {
  it("reads the three parameters, and nothing for a missing one", () => {
    expect(performerFilterFromSearch("?gender=female&trans=0&lib=1")).toEqual({
      gender: "female",
      trans: false,
      lib: true,
    });
    expect(performerFilterFromSearch("?lib=0")).toEqual({
      gender: null,
      trans: null,
      lib: false,
    });
    expect(performerFilterFromSearch("?gender=everyone")).toEqual({
      gender: null,
      trans: null,
      lib: null,
    });
    expect(performerFilterFromSearch("")).toEqual({
      gender: null,
      trans: null,
      lib: null,
    });
  });

  it("writes only the page layers it has", () => {
    expect(
      withPerformerFilterParams("/performers?mode=co", {
        gender: "male",
        trans: null,
        lib: false,
      })
    ).toBe("/performers?mode=co&gender=male&lib=0");
    expect(
      withPerformerFilterParams("/performers", {
        gender: null,
        trans: null,
        lib: null,
      })
    ).toBe("/performers");
  });
});
