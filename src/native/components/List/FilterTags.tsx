/**
 * Copied from Stash, ui/v2.5/src/components/List/FilterTags.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly; the sfw-mode
 * wording, the custom-fields criterion, the patch slot and the overflow
 * measurement are gone (the plugin has no such content, and its chip rows are
 * short enough to wrap). The unsupported-criterion warning glyph is not
 * drawn; an unsupported chip still refuses the click.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import {
  Badge,
  Button,
  faMagnifyingGlass,
  faTimes,
  Icon,
  React,
  useIntl,
} from "../../stash";
import type { Criterion } from "../../models/list-filter/criteria/criterion";
import { UnsupportedCriterion } from "../../models/list-filter/criteria/criterion";

export function FilterTag(props: {
  className?: string;
  label: unknown;
  onClick: () => void;
  onRemove: (event: { stopPropagation(): void }) => void;
  unsupported?: boolean;
}): unknown {
  return (
    <Badge
      className={`tag-item ${props.className ?? ""}${
        props.unsupported ? " unsupported" : ""
      }`.trim()}
      variant="secondary"
      onClick={() => {
        if (!props.unsupported) props.onClick();
      }}
    >
      {props.label}
      <Button
        variant="secondary"
        onClick={(event: { stopPropagation(): void }) => {
          props.onRemove(event);
          event.stopPropagation();
        }}
      >
        <Icon icon={faTimes} />
      </Button>
    </Badge>
  );
}

export interface IFilterTagsProps {
  searchTerm?: string;
  criteria: Criterion[];
  onEditSearchTerm?: () => void;
  onEditCriterion: (c: Criterion) => void;
  onRemoveCriterion: (c: Criterion) => void;
  onRemoveAll: () => void;
  onRemoveSearchTerm?: () => void;
}

export function FilterTags(props: IFilterTagsProps): unknown {
  const intl = useIntl();

  const tags: unknown[] = props.criteria.map((criterion) => (
    <FilterTag
      key={criterion.getId()}
      label={criterion.getLabel(intl)}
      unsupported={criterion instanceof UnsupportedCriterion}
      onClick={() => props.onEditCriterion(criterion)}
      onRemove={(event) => {
        event.stopPropagation();
        props.onRemoveCriterion(criterion);
      }}
    />
  ));

  if (props.searchTerm && props.searchTerm.length > 0) {
    tags.unshift(
      <FilterTag
        key="search-term"
        className="search-term-filter-tag"
        label={
          <span className="search-term">
            <Icon icon={faMagnifyingGlass} />
            {props.searchTerm}
          </span>
        }
        onClick={() => props.onEditSearchTerm?.()}
        onRemove={() => props.onRemoveSearchTerm?.()}
      />
    );
  }

  if (tags.length === 0) return null;

  return (
    <div className="wrap-tags filter-tags sdl-filter-tags">
      {tags}
      {tags.length >= 3 ? (
        <Button
          variant="minimal"
          className="clear-all-button"
          onClick={() => props.onRemoveAll()}
        >
          {intl.formatMessage({ id: "actions.clear" })}
        </Button>
      ) : null}
    </div>
  );
}
