// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The scene sidebar's composition.
 *
 * The header is the ported `FilteredSidebarHeader` in
 * `native/filter/FilterSidebar`, the footer is part of the filter kit's
 * composition, and the sections themselves live in `sections` (the valued
 * criteria) and `native/filter/SidebarDurationFilter` (the duration band);
 * this file only names the order a scene list draws them in. Stash's own
 * scene sidebar also carries rating, folder, markers, organized, duplicate
 * and performer age; those read the local library's files and history, which
 * this store does not hold, so they are absent rather than pretending.
 *
 * The sections are driven by the same `ListFilterModel` the dialog edits:
 * choosing a performer here and opening the dialog shows the same criterion.
 */
import type { CriterionOption } from "@/native/filter/criterion";
import type { ListFilterModel } from "@/native/filter/filter";
import { SidebarDurationFilter } from "@/native/filter/SidebarDurationFilter";
import { React, useIntl } from "@/native/stash";
import {
  LibrarySection,
  ReleasedSection,
  SceneStateSection,
} from "../criterion-sections";
import { EntitySection } from "../sections";

export function SceneFilterSections(props: {
  filter: ListFilterModel;
  setFilter: (filter: ListFilterModel) => void;
  endpoint: string;
  scope?: Record<string, unknown>;
  options: {
    performers: CriterionOption;
    studios: CriterionOption;
    tags: CriterionOption;
    duration: CriterionOption;
  };
}): unknown {
  const intl = useIntl();
  return (
    <>
      <ReleasedSection filter={props.filter} setFilter={props.setFilter} />
      <SceneStateSection filter={props.filter} setFilter={props.setFilter} />
      <LibrarySection filter={props.filter} setFilter={props.setFilter} />
      <EntitySection
        kind="studios"
        option={props.options.studios}
        filter={props.filter}
        setFilter={props.setFilter}
        endpoint={props.endpoint}
        scope={props.scope}
        title={intl.formatMessage({ id: "studios" })}
        singleValue
      />
      <EntitySection
        kind="performers"
        option={props.options.performers}
        filter={props.filter}
        setFilter={props.setFilter}
        endpoint={props.endpoint}
        scope={props.scope}
        title={intl.formatMessage({ id: "performers" })}
        singleValue={false}
      />
      <EntitySection
        kind="tags"
        option={props.options.tags}
        filter={props.filter}
        setFilter={props.setFilter}
        endpoint={props.endpoint}
        scope={props.scope}
        title={intl.formatMessage({ id: "tags" })}
        singleValue={false}
      />
      <SidebarDurationFilter
        option={props.options.duration}
        filter={props.filter}
        setFilter={props.setFilter}
      />
    </>
  );
}
