// @vitest-environment jsdom
/**
 * The create input a quick import sends.
 *
 * The import is one click with no dialog, so the only place a mistake can be
 * caught is here: a field in Stash's vocabulary is copied, anything that would
 * need translating is left out, and the stash-id link is always there.
 */
import { describe, expect, it } from "vitest";
import { importInput } from "@/features/entity/import/import-input";

const ENDPOINT = "https://javstash.org/graphql";
const ID = "cc39fb8a-5d84-4682-8aae-6a63bace2786";

describe("importInput", () => {
  it("maps a performer's profile onto Stash's create input", () => {
    const input = importInput(
      "performer",
      {
        name: "  RARA  ",
        image: "https://cdn/a.jpg",
        gender: "female",
        birthDate: "1994-12-17",
        country: "JP",
        ethnicity: "Asian",
        hairColor: "Black",
        eyeColor: "Brown",
        heightCm: 158.4,
        measurements: "85E-58-84",
        fakeTits: "Natural",
        careerStart: "2024",
        careerEnd: "2025",
        tattoos: "none",
        piercings: "ear",
        aliases: ["Baba", "  "],
      },
      ENDPOINT,
      ID
    );

    expect(input).toEqual({
      name: "RARA",
      image: "https://cdn/a.jpg",
      stash_ids: [{ endpoint: ENDPOINT, stash_id: ID }],
      gender: "FEMALE",
      birthdate: "1994-12-17",
      country: "JP",
      ethnicity: "Asian",
      hair_color: "Black",
      eye_color: "Brown",
      height_cm: 158,
      measurements: "85E-58-84",
      fake_tits: "Natural",
      career_start: "2024",
      career_end: "2025",
      tattoos: "none",
      piercings: "ear",
      alias_list: ["Baba"],
    });
  });

  it("leaves out what Stash could not take as it stands", () => {
    const input = importInput(
      "performer",
      {
        name: "A",
        image: "data:image/png;base64,AAAA",
        gender: "女性",
        birthDate: "1994/12/17",
        heightCm: 0,
      },
      ENDPOINT,
      ID
    );

    expect(input).toEqual({
      name: "A",
      stash_ids: [{ endpoint: ENDPOINT, stash_id: ID }],
    });
  });

  it("uses each kind's own field names", () => {
    expect(
      importInput(
        "studio",
        {
          name: "S",
          image: "https://cdn/s.png",
          details: "d",
          urls: ["https://s"],
          aliases: ["X"],
        },
        ENDPOINT,
        ID
      )
    ).toEqual({
      name: "S",
      image: "https://cdn/s.png",
      stash_ids: [{ endpoint: ENDPOINT, stash_id: ID }],
      aliases: ["X"],
      details: "d",
      urls: ["https://s"],
    });

    expect(
      importInput(
        "tag",
        { name: "T", description: "desc", aliases: ["Y"] },
        ENDPOINT,
        ID
      )
    ).toEqual({
      name: "T",
      stash_ids: [{ endpoint: ENDPOINT, stash_id: ID }],
      aliases: ["Y"],
      description: "desc",
    });
  });
});
