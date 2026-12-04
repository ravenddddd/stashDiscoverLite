// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { defaultPerformerFilter } from "@/config/list-preferences";
import {
  allowedGenders,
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

describe("the saved defaults", () => {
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
});
