import { describe, expect, it } from "vitest";
import {
  boxCareer,
  boxMeasurements,
  boxUrls,
  buildPerfDetailInput,
  mergeStashIds,
  modsToString,
  numOrUndefined,
} from "../../src/data/performer-fields";

describe("numOrUndefined", () => {
  it("parses a unit suffix and passes numbers through", () => {
    expect(numOrUndefined("160cm")).toBe(160);
    expect(numOrUndefined(168)).toBe(168);
  });

  it("returns undefined for empty and non-numeric values", () => {
    expect(numOrUndefined("")).toBeUndefined();
    expect(numOrUndefined(null)).toBeUndefined();
    expect(numOrUndefined(undefined)).toBeUndefined();
    expect(numOrUndefined("abc")).toBeUndefined();
    expect(numOrUndefined(Number.NaN)).toBeUndefined();
  });
});

describe("modsToString", () => {
  it("joins location and description", () => {
    expect(
      modsToString([
        { location: "left shoulder", description: "dragon" },
        { location: "右腰" },
      ])
    ).toBe("left shoulder: dragon; 右腰");
  });

  it("is empty for no modifications", () => {
    expect(modsToString(null)).toBe("");
    expect(modsToString([])).toBe("");
  });
});

describe("mergeStashIds", () => {
  it("replaces this source's id and keeps every other source", () => {
    expect(
      mergeStashIds(
        [
          { endpoint: "https://stashdb.org/graphql", stash_id: "old" },
          { endpoint: "https://javstash.org/graphql", stash_id: "keep" },
        ],
        "https://stashdb.org/graphql",
        "new"
      )
    ).toEqual([
      { endpoint: "https://stashdb.org/graphql", stash_id: "new" },
      { endpoint: "https://javstash.org/graphql", stash_id: "keep" },
    ]);
  });

  it("matches the endpoint case-insensitively", () => {
    expect(
      mergeStashIds(
        [{ endpoint: "HTTPS://STASHDB.ORG/graphql", stash_id: "old" }],
        "https://stashdb.org/graphql",
        "new"
      )
    ).toEqual([{ endpoint: "HTTPS://STASHDB.ORG/graphql", stash_id: "new" }]);
  });

  it("appends when the source is not linked yet", () => {
    expect(
      mergeStashIds(
        [{ endpoint: "https://javstash.org/graphql", stash_id: "x" }],
        "https://stashdb.org/graphql",
        7
      )
    ).toEqual([
      { endpoint: "https://javstash.org/graphql", stash_id: "x" },
      { endpoint: "https://stashdb.org/graphql", stash_id: 7 },
    ]);
  });

  it("drops entries with no endpoint", () => {
    expect(
      mergeStashIds([{ endpoint: null, stash_id: "x" }], "e", "1")
    ).toEqual([{ endpoint: "e", stash_id: "1" }]);
  });
});

describe("boxMeasurements", () => {
  it("joins bust, waist and hip", () => {
    expect(
      boxMeasurements({
        band_size: "80",
        cup_size: "B",
        waist_size: 60,
        hip_size: 90,
      })
    ).toBe("80B-60-90");
  });

  it("skips the parts the box did not send", () => {
    expect(boxMeasurements({ band_size: "80", cup_size: "B" })).toBe("80B");
    expect(boxMeasurements({})).toBe("");
  });
});

describe("boxCareer", () => {
  it("formats both ends, one end, or neither", () => {
    expect(boxCareer({ career_start_year: 2010, career_end_year: 2019 })).toBe(
      "2010 - 2019"
    );
    expect(boxCareer({ career_start_year: 2010 })).toBe("2010");
    expect(boxCareer({})).toBe("");
  });
});

describe("boxUrls", () => {
  it("reads both URL shapes and drops empty entries", () => {
    expect(
      boxUrls({ urls: ["https://a", { url: "https://b" }, { url: null }, ""] })
    ).toEqual(["https://a", "https://b"]);
  });
});

describe("buildPerfDetailInput", () => {
  it("fills blanks only when overwrite is off", () => {
    const input = buildPerfDetailInput(
      { id: "1", gender: "Female", country: "" },
      {
        gender: "Male",
        country: "Japan",
        birth_date: "1990-01-01",
        ethnicity: "MIDDLE_EASTERN",
      },
      false
    );
    expect(input).toEqual({
      country: "Japan",
      birthdate: "1990-01-01",
      ethnicity: "Middle Eastern",
    });
  });

  it("replaces existing values when overwrite is on", () => {
    const input = buildPerfDetailInput(
      { id: "1", gender: "Female" },
      { gender: "Male" },
      true
    );
    expect(input).toEqual({ gender: "Male" });
  });

  it("never writes an identical value", () => {
    const input = buildPerfDetailInput(
      { id: "1", gender: "Female" },
      { gender: "Female" },
      true
    );
    expect(input).toEqual({});
  });

  it("maps enums to Stash's display spelling", () => {
    expect(
      buildPerfDetailInput(
        { id: "1" },
        { hair_color: "BLONDE", eye_color: "GREEN" },
        false
      )
    ).toEqual({ hair_color: "Blonde", eye_color: "Green" });
  });

  it("writes height only when it is numeric", () => {
    expect(
      buildPerfDetailInput({ id: "1" }, { height: "168cm" }, false)
    ).toEqual({
      height_cm: 168,
    });
    expect(buildPerfDetailInput({ id: "1" }, { height: "abc" }, false)).toEqual(
      {}
    );
  });

  it("writes measurements, career, tattoos and piercings", () => {
    const input = buildPerfDetailInput(
      { id: "1" },
      {
        band_size: "80",
        cup_size: "B",
        waist_size: 60,
        hip_size: 90,
        career_start_year: 2010,
        career_end_year: 2019,
        tattoos: [{ location: "arm", description: "dragon" }],
        piercings: [{ location: "ear" }],
      },
      false
    );
    expect(input).toEqual({
      measurements: "80B-60-90",
      career_length: "2010 - 2019",
      tattoos: "arm: dragon",
      piercings: "ear",
    });
  });

  it("keeps local-only fields out of the input", () => {
    const input = buildPerfDetailInput(
      { id: "1", tattoos: "local only" },
      { gender: "Female" },
      true
    );
    expect(input).toEqual({ gender: "Female" });
  });

  it("accepts a missing local performer", () => {
    expect(buildPerfDetailInput(null, { country: "Japan" }, false)).toEqual({
      country: "Japan",
    });
  });
});
