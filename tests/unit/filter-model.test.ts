/**
 * The filter model: the criteria a list carries, what they mean to the
 * backend, and the round trip through the address.
 *
 * The model is a port of Stash's `ListFilterModel`; what this pins is the
 * part the port could get wrong on its own — the request shape the Python
 * side reads, and the encode/decode a deep link depends on.
 */
import { describe, expect, it } from "vitest";
import { ListFilterModel } from "@/native/filter/filter";
import { CriterionModifier } from "@/native/filter/types";
import {
  NumberCriterion,
  ObjectsCriterion,
  StringCriterion,
} from "@/native/filter/criterion";

function model() {
  return new ListFilterModel();
}

describe("the filter model", () => {
  it("starts empty, with Stash's date-descending order", () => {
    const filter = model();
    expect(filter.count()).toBe(0);
    expect(filter.sortBy).toBe("date");
    expect(filter.sortDirection).toBe("desc");
    expect(filter.itemsPerPage).toBe(40);
  });

  it("counts criteria, not the search term", () => {
    const filter = model().setSearchTerm("abc");
    expect(filter.count()).toBe(0);

    const withTitle = filter.replaceCriteria("title", [
      Object.assign(filter.makeCriterion("title"), { value: "x" }),
    ]);
    expect(withTitle.count()).toBe(1);
  });

  it("writes a string criterion the way the backend reads it", () => {
    const filter = model();
    const criterion = filter.makeCriterion("title") as StringCriterion;
    criterion.value = "hello";
    const { title } = filter.replaceCriteria("title", [criterion]).makeFilter();
    expect(title).toEqual({
      value: "hello",
      modifier: CriterionModifier.Equals,
    });
  });

  it("writes a duration range with both bounds", () => {
    const filter = model();
    const criterion = filter.makeCriterion("duration") as NumberCriterion;
    criterion.modifier = CriterionModifier.Between;
    criterion.value = { value: 600, value2: 1200 };
    const output = filter.replaceCriteria("duration", [criterion]).makeFilter();
    expect(output.duration).toEqual({
      modifier: CriterionModifier.Between,
      value: 600,
      value2: 1200,
    });
  });

  it("writes entity lists with their excluded ids", () => {
    const filter = model();
    const criterion = filter.makeCriterion("performers") as ObjectsCriterion;
    criterion.value = {
      items: [{ id: "a", label: "Actor A" }],
      excluded: [{ id: "b", label: "Actor B" }],
    };
    const output = filter
      .replaceCriteria("performers", [criterion])
      .makeFilter();
    expect(output.performers).toEqual({
      value: ["a"],
      excludes: ["b"],
      modifier: CriterionModifier.IncludesAll,
    });
  });

  it("drops an invalid criterion from the request and the count", () => {
    const filter = model();
    const criterion = filter.makeCriterion("duration") as NumberCriterion;
    criterion.value = { value: undefined, value2: undefined };
    const withIt = filter.replaceCriteria("duration", [criterion]);
    expect(withIt.count()).toBe(1);
    expect(withIt.makeFilter()).toEqual({});
    expect(withIt.criteriaQueryParams()).toEqual([]);
  });

  it("round-trips every criterion through the address", () => {
    const filter = model();
    const title = filter.makeCriterion("title") as StringCriterion;
    title.value = "a & b = c";
    const performers = filter.makeCriterion("performers") as ObjectsCriterion;
    performers.value = { items: [{ id: "p1", label: "P" }], excluded: [] };
    const duration = filter.makeCriterion("duration") as NumberCriterion;
    duration.modifier = CriterionModifier.GreaterThan;
    duration.value = { value: 300, value2: undefined };

    const written = filter
      .replaceCriteria("title", [title])
      .replaceCriteria("performers", [performers])
      .replaceCriteria("duration", [duration]);

    const encoded = written.criteriaQueryParams();
    const url = new URLSearchParams();
    for (const value of encoded) url.append("c", value);

    const read = model();
    read.configureCriteria(url.getAll("c"));

    expect(read.criteriaQueryParams()).toEqual(encoded);
    expect(read.makeFilter()).toEqual(written.makeFilter());
    const decoded = (
      read.criteriaFor("duration")[0] as NumberCriterion | undefined
    )?.value;
    expect((decoded as { value: number }).value).toBe(300);
  });

  it("keeps a criterion this version does not know, but does not send it", () => {
    const filter = model();
    filter.configureCriteria([
      JSON.stringify({ type: "phash_distance", modifier: "EQUALS", value: 4 }),
    ]);
    expect(filter.count()).toBe(1);
    expect(filter.makeFilter()).toEqual({});
  });

  it("does not apply a malformed criterion", () => {
    const filter = model();
    filter.configureCriteria(["{not json"]);
    expect(filter.count()).toBe(0);
  });

  it("resets the page when a criterion is added or removed", () => {
    const filter = model().changePage(4);
    const title = filter.makeCriterion("title") as StringCriterion;
    title.value = "x";
    const added = filter.replaceCriteria("title", [title]);
    expect(added.currentPage).toBe(1);
    expect(added.removeCriterion("title").currentPage).toBe(1);
    // Removing a criterion the filter does not hold changes nothing.
    expect(filter.removeCriterion("tags").currentPage).toBe(4);
  });
});
