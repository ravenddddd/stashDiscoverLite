// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * Copied from Stash, ui/v2.5/src/components/List/FilterTags.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly; the sfw-mode
 * wording, the custom-fields criterion and the patch slot are gone (the
 * plugin has no such content); the overflow chips sit behind a "+N" badge
 * rather than Stash's hover popover — the row is a summary and the popover is
 * a desktop-only affordance on a touch screen.
 */
import {
  Badge,
  Button,
  faMagnifyingGlass,
  faTimes,
  Icon,
  React,
  useDebounce,
  useIntl,
} from "../stash";
import type { Criterion } from "./criterion";
import { UnsupportedCriterion } from "./criterion";

export function TagItem(props: {
  className?: string;
  onClick?: (event: unknown) => void;
  children?: unknown;
}): unknown {
  return (
    <Badge
      className={`tag-item${props.className ? ` ${props.className}` : ""}`}
      variant="secondary"
      onClick={props.onClick}
    >
      {props.children}
    </Badge>
  );
}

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
  truncateOnOverflow?: boolean;
}

export function FilterTags(props: IFilterTagsProps): unknown {
  const intl = useIntl();
  const ref = React.useRef<HTMLDivElement | null>(null);

  const [cutoff, setCutoff] = React.useState<number | undefined>(undefined);
  const [version, setVersion] = React.useState(0);
  const elementGap = 10;
  const moreTagWidth = 80;

  const debounceResetCutoff = useDebounce(() => {
    setCutoff(undefined);
    setVersion((value) => value + 1);
  }, 100);

  React.useEffect(() => {
    if (!props.truncateOnOverflow || !ref.current) return;
    const observer = new ResizeObserver(() => debounceResetCutoff());
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [props.truncateOnOverflow, debounceResetCutoff]);

  // Recalculate on every render: the chips' widths are what it depends on.
  React.useLayoutEffect(() => {
    if (!props.truncateOnOverflow || !ref.current) {
      setCutoff(undefined);
      return;
    }

    const current = ref.current;
    const containerWidth = current.clientWidth;
    const children = Array.from(current.children) as HTMLElement[];

    const more = children.find((child) =>
      child.classList.contains("more-tags")
    );
    if (more && cutoff !== undefined) return;

    const chips = children.filter(
      (child) =>
        child.classList.contains("tag-item") ||
        child.classList.contains("clear-all-button")
    );
    const clearAll = children.find((child) =>
      child.classList.contains("clear-all-button")
    );

    const total = chips.reduce(
      (sum, child, index) =>
        sum +
        (child.offsetWidth ?? 0) +
        (index === chips.length - 1 ? 0 : elementGap),
      0
    );
    if (containerWidth >= total) {
      setCutoff(undefined);
      return;
    }

    let width = moreTagWidth + (clearAll?.offsetWidth ?? 0);
    let visible = 0;
    for (const child of children) {
      width += (child.offsetWidth ?? 0) + elementGap;
      if (width > containerWidth) break;
      visible++;
    }
    setCutoff(visible);
  });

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

  const visible = cutoff !== undefined ? tags.slice(0, cutoff) : tags;
  const hidden = cutoff !== undefined ? tags.slice(cutoff) : [];

  return (
    <div
      className="wrap-tags filter-tags sdl-filter-tags"
      ref={ref}
      data-version={version}
    >
      {visible}
      {hidden.length ? (
        <Badge className="tag-item more-tags" variant="secondary">
          +{hidden.length}
        </Badge>
      ) : null}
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
