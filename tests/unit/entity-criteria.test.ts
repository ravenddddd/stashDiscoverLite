/**
 * An entity page's window and scene state, as the criteria its address
 * carries.
 *
 * The page's toolbar buttons, dialog and sidebar edit the same entries; the
 * seed only fills what an address does not name, so a link that chose a filter
 * keeps it.
 */
import { describe, expect, it } from "vitest";
import { FilmListFilterOptions } from "@/native/models/list-filter/scenes";
import { filterFromPage } from "@/features/filter/host";
import {
  seedEntityCriteriaModel,
  seedEntityCriteriaValues,
} from "@/features/entities/criteria";

function encode(entry: Record<string, unknown>): string {
  return JSON.stringify(entry);
}

function decode(values: readonly string[]) {
  return filterFromPage(
    { criteria: values },
    FilmListFilterOptions
  ).makeFilter();
}

describe("an entity page's criteria", () => {
  it("seeds the window and the state into an empty address", () => {
    const values = seedEntityCriteriaValues([], {
      released: ["released"],
      scene_state: ["wanted"],
      library: ["missing"],
    });
    expect(decode(values)).toMatchObject({
      released: { value: ["released"], modifier: "INCLUDES" },
      scene_state: { value: ["wanted"], modifier: "INCLUDES" },
    });
  });

  it("leaves the window out when the reader includes pre-orders", () => {
    // Absent is both ends; the scenes lists never write the two values.
    const values = seedEntityCriteriaValues([], {
      released: [],
      scene_state: ["normal"],
      library: ["missing"],
    });
    expect(decode(values)).not.toHaveProperty("released");
    expect(decode(values)).toMatchObject({
      scene_state: { value: ["normal"], modifier: "INCLUDES" },
    });
  });

  it("keeps an address's own choices and fills the missing entry", () => {
    const seeded = seedEntityCriteriaValues(
      [
        encode({
          type: "scene_state",
          value: ["ignored"],
          modifier: "INCLUDES",
        }),
      ],
      { released: ["released"], scene_state: ["normal"], library: ["missing"] }
    );
    expect(decode(seeded)).toMatchObject({
      released: { value: ["released"], modifier: "INCLUDES" },
      scene_state: { value: ["ignored"], modifier: "INCLUDES" },
    });
  });

  it("keeps the dialog's other criteria", () => {
    const seeded = seedEntityCriteriaValues(
      [
        encode({
          type: "duration",
          modifier: "BETWEEN",
          value: { value: 600, value2: 1200 },
        }),
      ],
      { released: ["released"], scene_state: ["normal"], library: ["missing"] }
    );
    expect(decode(seeded)).toMatchObject({
      duration: { modifier: "BETWEEN", value: 600, value2: 1200 },
    });
  });

  it("returns the address unchanged when every entry is already named", () => {
    const model = filterFromPage(
      {
        criteria: [
          encode({
            type: "released",
            value: ["released"],
            modifier: "INCLUDES",
          }),
          encode({
            type: "scene_state",
            value: ["normal"],
            modifier: "INCLUDES",
          }),
          encode({
            type: "library",
            value: ["missing"],
            modifier: "INCLUDES",
          }),
        ],
      },
      FilmListFilterOptions
    );
    expect(
      seedEntityCriteriaModel(model, {
        released: [],
        scene_state: ["ignored"],
        library: [],
      }).criteriaQueryParams()
    ).toEqual(model.criteriaQueryParams());
  });
});
