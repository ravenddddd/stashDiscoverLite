// @vitest-environment jsdom
/**
 * The state filter's reading and writing of Stash's filter model.
 *
 * The model Stash keeps is a live object with private helpers; this module only
 * clones it and replaces one field's conditions, so the tests pin exactly that:
 * what a selection decodes from, what it encodes back into, and that everything
 * this plugin does not own is carried through.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  EMPTY_SELECTION,
  findListFilter,
  type FilterCriterion,
  type ListFilterModel,
  readStateSelection,
  stateFilterQuery,
} from "@/features/filter/state/model";
import { isStateChip, relabelStateTags } from "@/features/filter/state/tags";
import { patchStateCriteria } from "@/features/entity/filter/chip-words";
import { setLocale, setNativeFormatter } from "@/lib/i18n";
import { STATE_FIELD } from "@/data/state-field";

function cloneCriterion(criterion: FilterCriterion): FilterCriterion {
  return {
    criterionOption: { ...(criterion.criterionOption ?? {}) },
    value: (criterion.value ?? []).map((condition) => ({
      ...condition,
      value: condition.value ? condition.value.slice() : undefined,
    })),
  };
}

/** A filter model with the one thing this plugin uses: a custom-fields criterion. */
function model(criteria: FilterCriterion[] = []): ListFilterModel {
  const filter: ListFilterModel = {
    criteria,
    options: {
      criterionOptions: [
        {
          type: "custom_fields",
          makeCriterion(): FilterCriterion {
            return { criterionOption: { type: "custom_fields" }, value: [] };
          },
        },
      ],
    },
    clone(): ListFilterModel {
      return model(filter.criteria?.map(cloneCriterion) ?? []);
    },
    // Enough to see what was asked for: the conditions of every criterion.
    makeQueryParameters(): string {
      return JSON.stringify(
        (filter.criteria ?? []).map((criterion) => criterion.value ?? [])
      );
    },
  };
  return filter;
}

function conditionsOf(query: string | null): unknown {
  return query === null ? null : (JSON.parse(query) as unknown);
}

function withCriterion(conditions: FilterCriterion["value"]): ListFilterModel {
  return model([
    { criterionOption: { type: "custom_fields" }, value: conditions },
  ]);
}

describe("readStateSelection", () => {
  it("reads the EQUALS values it writes", () => {
    expect(
      readStateSelection(
        withCriterion([
          { field: STATE_FIELD, modifier: "EQUALS", value: ["ignored"] },
        ])
      )
    ).toEqual(["ignored"]);
  });

  it("ignores the presence and exclude conditions older versions wrote", () => {
    expect(
      readStateSelection(
        withCriterion([{ field: STATE_FIELD, modifier: "NOT_NULL" }])
      )
    ).toEqual([]);
    expect(
      readStateSelection(
        withCriterion([
          { field: STATE_FIELD, modifier: "NOT_EQUALS", value: ["subscribed"] },
        ])
      )
    ).toEqual([]);
  });

  it("ignores other fields, and matches our field however it was typed", () => {
    const selection = readStateSelection(
      withCriterion([
        { field: "plugin.other.field", modifier: "EQUALS", value: ["x"] },
        {
          field: STATE_FIELD.toUpperCase(),
          modifier: "EQUALS",
          value: ["subscribed"],
        },
      ])
    );
    expect(selection).toEqual(["subscribed"]);
  });

  it("says nothing about a filter with no custom-fields criterion", () => {
    expect(readStateSelection(model())).toEqual([]);
    expect(
      readStateSelection(model([{ criterionOption: { type: "tags" } }]))
    ).toEqual([]);
  });
});

describe("stateFilterQuery", () => {
  it("writes the selection as one EQUALS condition", () => {
    const query = stateFilterQuery(withCriterion([]), [
      "ignored",
      "subscribed",
    ]);
    expect(conditionsOf(query)).toEqual([
      [
        {
          field: STATE_FIELD,
          modifier: "EQUALS",
          value: ["ignored", "subscribed"],
        },
      ],
    ]);
  });

  it("keeps another field's conditions and replaces only ours", () => {
    const filter = withCriterion([
      { field: "plugin.other.field", modifier: "EQUALS", value: ["x"] },
      { field: STATE_FIELD, modifier: "EQUALS", value: ["subscribed"] },
    ]);
    const query = stateFilterQuery(filter, ["ignored"]);
    expect(conditionsOf(query)).toEqual([
      [
        { field: "plugin.other.field", modifier: "EQUALS", value: ["x"] },
        { field: STATE_FIELD, modifier: "EQUALS", value: ["ignored"] },
      ],
    ]);
    // The model is cloned, not mutated: Stash's live filter cannot be changed
    // behind its own back.
    expect(filter.criteria?.[0]?.value?.[1]?.value).toEqual(["subscribed"]);
  });

  it("drops the criterion when nothing is asked for any more", () => {
    const query = stateFilterQuery(
      withCriterion([
        { field: STATE_FIELD, modifier: "EQUALS", value: ["ignored"] },
      ]),
      EMPTY_SELECTION
    );
    expect(conditionsOf(query)).toEqual([]);
  });

  it("creates the criterion on a filter that has none", () => {
    const query = stateFilterQuery(model(), ["subscribed"]);
    expect(conditionsOf(query)).toEqual([
      [{ field: STATE_FIELD, modifier: "EQUALS", value: ["subscribed"] }],
    ]);
  });

  it("answers null when the list has no custom-fields criterion to attach to", () => {
    const filter: ListFilterModel = {
      criteria: [],
      options: { criterionOptions: [] },
      clone: () => filter,
      makeQueryParameters: () => "",
    };
    expect(stateFilterQuery(filter, EMPTY_SELECTION)).toBeNull();
  });
});

describe("findListFilter", () => {
  it("finds the model on a nested element's props", () => {
    const filter = model();
    const node = {
      props: {
        children: [
          { props: { children: { props: { filter, children: null } } } },
        ],
      },
    };
    expect(findListFilter(node)).toBe(filter);
  });

  it("answers null for a tree that carries none", () => {
    expect(findListFilter({ props: { children: "text" } })).toBeNull();
    expect(findListFilter(null)).toBeNull();
  });
});

describe("relabelStateTags", () => {
  // Stash's own words, as its formatter hands them over in the running app.
  const native: Record<string, string> = {
    "criterion_modifier.equals": "是",
    "criterion_modifier.not_equals": "不是",
  };

  beforeAll(() => {
    setLocale("zh-CN");
    setNativeFormatter((descriptor) => native[descriptor.id] ?? descriptor.id);
  });

  afterAll(() => {
    setLocale("");
    setNativeFormatter(null);
  });

  function tag(text: string, host = ".filter-tags"): HTMLElement {
    const li = document.createElement("li");
    li.className = "tag-item";
    li.appendChild(document.createTextNode(`${text} `));
    li.appendChild(document.createElement("button"));
    document.querySelector(host)?.appendChild(li);
    return li;
  }

  it("re-words the field's name and its values, keeping Stash's own modifier word", () => {
    document.body.innerHTML = '<ul class="filter-tags"></ul>';
    const listChip = tag(
      `${STATE_FIELD} (custom field) 是 ignored, subscribed`
    );
    const other = tag("标签 是 某物");

    relabelStateTags();
    expect(listChip.firstChild?.nodeValue).toBe("状态 是 忽略, 订阅");
    expect(other.firstChild?.nodeValue).toBe("标签 是 某物 ");
  });

  it("words the card's pill too, where the text runs the words together", () => {
    document.body.innerHTML =
      '<div class="edit-filter-dialog"><div class="criterion-list"><div class="filter-tags"></div></div></div>';
    const pill = tag(
      `${STATE_FIELD}是ignored, subscribed`,
      ".edit-filter-dialog .criterion-list .filter-tags"
    );

    relabelStateTags();
    expect(pill.firstChild?.nodeValue).toBe("状态 是 忽略, 订阅");
  });

  it("re-words a chip React reused: a stale mark must not hide it", () => {
    document.body.innerHTML = '<ul class="filter-tags"></ul>';
    const ours = tag(`${STATE_FIELD} (custom field) 是 subscribed`);

    relabelStateTags();
    expect(ours.firstChild?.nodeValue).toBe("状态 是 订阅");

    // Stash rewrites the same node's text; our mark is still the old wording.
    if (ours.firstChild)
      ours.firstChild.nodeValue = `${STATE_FIELD} 是 subscribed, ignored `;
    expect(ours.getAttribute("data-sdl-state")).toBe("状态 是 订阅");

    relabelStateTags();
    expect(ours.firstChild?.nodeValue).toBe("状态 是 订阅, 忽略");
  });

  it("recognises a chip Stash drew with the criterion's own words", () => {
    document.body.innerHTML = '<ul class="filter-tags"></ul>';
    const worded = tag("状态 是 订阅");
    // The card hides Stash's chip for this field by this test; the field's
    // heading is the one word no other criterion's label starts with.
    expect(isStateChip(worded)).toBe(true);
  });

  it("can be scoped to one row, leaving the rest for the model patch", () => {
    document.body.innerHTML =
      '<ul class="filter-tags" id="inside"></ul>' +
      '<ul class="filter-tags" id="outside"></ul>';
    const inside = tag(
      `${STATE_FIELD} (custom field) 是 subscribed`,
      "#inside"
    );
    const outside = tag(
      `${STATE_FIELD} (custom field) 是 subscribed`,
      "#outside"
    );

    relabelStateTags(document.querySelector("#inside") ?? document);

    expect(inside.firstChild?.nodeValue).toBe("状态 是 订阅");
    expect(outside.firstChild?.nodeValue).toBe(
      `${STATE_FIELD} (custom field) 是 subscribed `
    );
  });

  it("leaves a chip that is not about this field alone", () => {
    document.body.innerHTML = '<ul class="filter-tags"></ul>';
    const other = tag("plugin.other.field (custom field) 是 x");
    relabelStateTags();
    expect(other.firstChild?.nodeValue).toBe(
      "plugin.other.field (custom field) 是 x "
    );
  });
});

describe("patchStateCriteria", () => {
  function criterion(conditions: Array<Record<string, unknown>>): {
    value: Array<Record<string, unknown>>;
    getLabel(intl?: unknown): string;
    getValueLabel(intl?: unknown, condition?: Record<string, unknown>): string;
  } {
    return {
      value: conditions,
      getLabel: () => `raw got ${conditions.length}`,
      getValueLabel: (_intl, condition) =>
        `raw value ${String(condition?.field ?? "")}`,
    };
  }

  it("words this field's labels where Stash asks for them", () => {
    setLocale("zh-CN");
    const words: Record<string, string> = {
      "criterion_modifier.equals": "是",
    };
    setNativeFormatter((descriptor) => words[descriptor.id] ?? descriptor.id);

    const ours = criterion([
      { field: STATE_FIELD, modifier: "EQUALS", value: ["ignored"] },
    ]);
    const other = criterion([
      { field: "plugin.other.field", modifier: "EQUALS", value: ["x"] },
    ]);
    const filter = { criteria: [ours, other] } as unknown as ListFilterModel;

    patchStateCriteria(filter);

    expect(ours.getLabel()).toBe("状态 是 忽略");
    expect(other.getLabel()).toBe("raw got 1");

    // A multi-condition criterion is drawn one tag per condition; a shape this
    // version no longer writes is left to Stash.
    expect(
      ours.getValueLabel(undefined, {
        field: STATE_FIELD,
        modifier: "NOT_EQUALS",
        value: ["subscribed"],
      })
    ).toBe(`raw value ${STATE_FIELD}`);
    expect(
      ours.getValueLabel(undefined, {
        field: "plugin.other.field",
        modifier: "EQUALS",
        value: ["x"],
      })
    ).toBe("raw value plugin.other.field");

    setLocale("");
    setNativeFormatter(null);
  });

  it("leaves criteria whose value is not a list alone", () => {
    // `rating100` holds `{value: 100}`, not an array: reaching into it must not
    // throw while Stash renders a list of performers.
    const rating = {
      value: { value: 100 },
      getLabel: () => "raw rating",
    };
    const filter = {
      criteria: [rating],
    } as unknown as ListFilterModel;

    expect(() => patchStateCriteria(filter)).not.toThrow();
    expect(rating.getLabel()).toBe("raw rating");
  });

  it("wraps a criterion once", () => {
    const ours = criterion([
      { field: STATE_FIELD, modifier: "EQUALS", value: ["subscribed"] },
    ]);
    const filter = { criteria: [ours] } as unknown as ListFilterModel;
    patchStateCriteria(filter);
    const patched = ours.getLabel;
    patchStateCriteria(filter);
    expect(ours.getLabel).toBe(patched);
  });
});
