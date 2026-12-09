/**
 * Copied from Stash, ui/v2.5/src/components/List/Filters/BooleanFilter.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly. Clicking the
 * checked value clears it, as Stash's does, so the criterion can go back to
 * "unset". The criterion name and the section id fall back to the criterion's
 * own values because the plugin's callers do not pass them.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { FormCheck, FormattedMessage, React, useIntl } from "../../../stash";
import {
  criterionName,
  type BooleanCriterion,
} from "../../../models/list-filter/criteria/criterion";
import type { CriterionOption } from "../../../models/list-filter/criteria/criterion";
import type { ListFilterModel } from "../../../models/list-filter/filter";
import { SidebarListFilter, type Option } from "./SidebarListFilter";

export function BooleanFilter(props: {
  criterion: BooleanCriterion;
  setCriterion: (criterion: BooleanCriterion) => void;
}): unknown {
  function onSelect(value: boolean): void {
    const next = props.criterion.clone() as BooleanCriterion;
    const stored = value ? "true" : "false";
    next.value = next.value === stored ? "" : stored;
    props.setCriterion(next);
  }

  return (
    <div className="boolean-filter">
      <FormCheck
        id={`${props.criterion.getId()}-true`}
        onChange={() => onSelect(true)}
        checked={props.criterion.value === "true"}
        type="radio"
        label={<FormattedMessage id="true" />}
      />
      <FormCheck
        id={`${props.criterion.getId()}-false`}
        onChange={() => onSelect(false)}
        checked={props.criterion.value === "false"}
        type="radio"
        label={<FormattedMessage id="false" />}
      />
    </div>
  );
}

/** The boolean criterion as a sidebar list: the true / false pair. */
export function SidebarBooleanFilter(props: {
  title?: unknown;
  option: CriterionOption;
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  sectionID?: string;
}): unknown {
  const intl = useIntl();
  const trueOption: Option = {
    id: "true",
    label: intl.formatMessage({ id: "true" }),
  };
  const falseOption: Option = {
    id: "false",
    label: intl.formatMessage({ id: "false" }),
  };
  const criterion = props.filter.criteriaFor(props.option.type)[0] as
    | BooleanCriterion
    | undefined;
  const selected =
    criterion?.value === "true"
      ? [trueOption]
      : criterion?.value === "false"
        ? [falseOption]
        : [];
  const candidates = [trueOption, falseOption].filter(
    (candidate) => !selected.some((entry) => entry.id === candidate.id)
  );

  function onSelect(item: Option): void {
    const next = criterion
      ? criterion.clone()
      : (props.option.makeCriterion() as BooleanCriterion);
    next.value = item.id;
    props.setFilter(props.filter.replaceCriteria(props.option.type, [next]));
  }

  function onUnselect(): void {
    props.setFilter(props.filter.removeCriterion(props.option.type));
  }

  return (
    <SidebarListFilter
      title={props.title ?? criterionName(intl, props.option)}
      candidates={candidates}
      onSelect={onSelect}
      onUnselect={onUnselect}
      selected={selected}
      singleValue
      sectionID={props.sectionID ?? props.option.type}
    />
  );
}
