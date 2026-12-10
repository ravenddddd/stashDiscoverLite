// @vitest-environment jsdom
/**
 * The date picker's today cap: a release date can be a future pre-order, so
 * that criterion's calendar must not stop at today; a birth date still does.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
// React is a test-only dependency with no types on purpose; see setup-dom.ts.
// @ts-expect-error -- untyped on purpose
import * as React from "react";
import { cleanup, render } from "@testing-library/react";

const picker = vi.hoisted(() => ({
  props: null as Record<string, unknown> | null,
}));

vi.mock("react-datepicker", () => ({
  default: (props: Record<string, unknown>) => {
    picker.props = props;
    return null;
  },
}));

import { DateFilter } from "@/native/components/List/Filters/DateFilter";
import { DateInput } from "@/native/components/Shared/DateInput";
import {
  createDateCriterionOption,
  DateCriterion,
} from "@/native/models/list-filter/criteria/criterion";

function criterion(type: "date" | "birthdate"): DateCriterion {
  return new DateCriterion(createDateCriterionOption(type));
}

afterEach(cleanup);

describe("the calendar's today cap", () => {
  it("is kept for an ordinary date field", () => {
    render(
      React.createElement(DateInput, {
        value: "",
        onValueChange: () => undefined,
      })
    );
    expect(picker.props?.maxDate).toBeInstanceOf(Date);
  });

  it("is dropped when the field allows future dates", () => {
    render(
      React.createElement(DateInput, {
        value: "",
        onValueChange: () => undefined,
        allowFuture: true,
      })
    );
    expect(picker.props?.maxDate).toBeUndefined();
  });

  it("lets a release date reach the future, but not a birth date", () => {
    render(
      React.createElement(DateFilter, {
        criterion: criterion("date"),
        onValueChanged: () => undefined,
      })
    );
    expect(picker.props?.maxDate).toBeUndefined();

    cleanup();
    render(
      React.createElement(DateFilter, {
        criterion: criterion("birthdate"),
        onValueChanged: () => undefined,
      })
    );
    expect(picker.props?.maxDate).toBeInstanceOf(Date);
  });
});
