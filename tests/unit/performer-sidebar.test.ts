// @vitest-environment jsdom
/**
 * The performer sidebar's sections, drawn like native Stash's: state rows,
 * the favourite true/false pair and the age presets all write the same
 * criteria the dialog edits.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installOverlayStubs } from "./helpers/overlay-stubs";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render as renderTree } from "@testing-library/react";
import { setLocale } from "@/lib/i18n";
import { installReactDom } from "./helpers/react-dom";
import type {
  BooleanCriterion,
  MultiStringCriterion,
  NumberCriterion,
} from "@/native/models/list-filter/criteria/criterion";
import { CriterionModifier } from "@/native/models/list-filter/types";
import type { ListFilterModel } from "@/native/models/list-filter/filter";
import { SidebarBooleanFilter } from "@/native/components/List/Filters/BooleanFilter";
import { SidebarAgeFilter } from "@/native/components/List/Filters/SidebarAgeFilter";
import { StatusSection } from "@/features/filter/criterion-sections";
import { PerformerListFilterOptions } from "@/features/filter/performers/model";
import { filterFromPage } from "@/features/filter/host";

function model(criteria: string[] = []): ListFilterModel {
  return filterFromPage({ criteria, search: "" }, PerformerListFilterOptions);
}

function optionOf(type: string) {
  const option = PerformerListFilterOptions.criterionOptions.find(
    (candidate) => candidate.type === type
  );
  if (!option) throw new Error(`performers filter has no ${type} criterion`);
  return option;
}

/**
 * The plugin's real `Collapse` is the host's component, absent in jsdom;
 * render its children when it is told to be open, so a clicked section has
 * rows to assert.
 */
function installCollapse(): void {
  const api = (window as unknown as { PluginApi?: Record<string, unknown> })
    .PluginApi as
    | { libraries?: { Bootstrap?: Record<string, unknown> } }
    | undefined;
  const bootstrap = api?.libraries?.Bootstrap;
  if (!bootstrap) return;
  bootstrap.Collapse = (props: { in?: boolean; children?: unknown }) =>
    props.in ? React.createElement("div", null, props.children) : null;
}

function clickFirstCandidate(container: HTMLElement): void {
  const row = container.querySelector(
    "li.unselected-object:not(.modifier-object) a"
  );
  if (row instanceof HTMLElement) row.click();
}

beforeEach(() => {
  installOverlayStubs();
  installCollapse();
  localStorage.clear();
  setLocale("");
  installReactDom();
});

afterEach(() => {
  cleanup();
});

describe("the performer sidebar's sections", () => {
  it("writes the state selection from the row list", () => {
    localStorage.setItem("SDL:filterSection:status", "1");
    let next: ListFilterModel | undefined;
    const { container } = renderTree(
      React.createElement(StatusSection, {
        filter: model(),
        setFilter: (value: ListFilterModel) => {
          next = value;
        },
      })
    );
    clickFirstCandidate(container);

    const criterion = next?.criteriaFor("status")[0] as MultiStringCriterion;
    expect(criterion.value).toEqual(["subscribed"]);
    expect(criterion.modifier).toBe(CriterionModifier.Equals);
  });

  it("writes the favourite criterion from the true/false rows", () => {
    localStorage.setItem("SDL:filterSection:favourite", "1");
    let next: ListFilterModel | undefined;
    const { container } = renderTree(
      React.createElement(SidebarBooleanFilter, {
        option: optionOf("filter_favorites"),
        filter: model(),
        sectionID: "favourite",
        setFilter: (value: ListFilterModel) => {
          next = value;
        },
      })
    );
    clickFirstCandidate(container);

    const criterion = next?.criteriaFor(
      "filter_favorites"
    )[0] as BooleanCriterion;
    expect(criterion.value).toBe("true");
  });

  it("writes the age preset as the native range criterion", () => {
    localStorage.setItem("SDL:filterSection:age", "1");
    let next: ListFilterModel | undefined;
    const { container } = renderTree(
      React.createElement(SidebarAgeFilter, {
        option: optionOf("age"),
        filter: model(),
        setFilter: (value: ListFilterModel) => {
          next = value;
        },
      })
    );
    clickFirstCandidate(container);

    const criterion = next?.criteriaFor("age")[0] as NumberCriterion;
    expect(criterion.modifier).toBe("BETWEEN");
    expect(criterion.value.value).toBe(18);
    expect(criterion.value.value2).toBe(25);
  });
});

describe("the age slider's state", () => {
  function ageFilter(min: number, max: number): ListFilterModel {
    const base = model();
    const criterion = base.makeCriterion("age") as NumberCriterion;
    criterion.modifier = CriterionModifier.Between;
    criterion.value.value = min;
    criterion.value.value2 = max;
    return base.replaceCriteria("age", [criterion]);
  }

  it("follows a criterion edited outside the control", () => {
    localStorage.setItem("SDL:filterSection:age", "1");
    const noop = (): void => undefined;
    const { container, rerender } = renderTree(
      React.createElement(SidebarAgeFilter, {
        option: optionOf("age"),
        filter: ageFilter(20, 40),
        setFilter: noop,
      })
    );
    const values = (): string[] =>
      [
        ...container.querySelectorAll<HTMLInputElement>(
          "input.age-label-input"
        ),
      ].map((input) => input.value);
    expect(values()).toEqual(["20", "40"]);

    // The dialog (or a chip) changed the same criterion; the slider must not
    // keep the range it opened with.
    rerender(
      React.createElement(SidebarAgeFilter, {
        option: optionOf("age"),
        filter: ageFilter(30, 50),
        setFilter: noop,
      })
    );
    expect(values()).toEqual(["30", "50"]);
  });
});
