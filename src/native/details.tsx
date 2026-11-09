// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The small pieces Stash's detail pages share.
 *
 * Copied from Stash's detail page shell and used by the plugin's performer and
 * studio pages:
 *   ui/v2.5/src/components/Shared/DetailItem.tsx
 *   ui/v2.5/src/components/Shared/DetailsPage/{DetailTitle,AliasList,HeaderImage}.tsx
 *   ui/v2.5/src/components/Shared/CollapseButton.tsx
 *
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 */
import {
  Button,
  faChevronDown,
  faChevronUp,
  FormattedMessage,
  Icon,
  React,
} from "./stash";

/** A stash-box link: the source, its id there, and the source's name. */
export interface StashID {
  endpoint: string;
  stash_id: string;
  /** The configured source's name, when the caller knows it. */
  name?: string;
}

/** `DetailItem`: one labelled field in a detail group. */
export function DetailItem(props: {
  id?: string | null;
  value?: unknown;
  title?: string;
  fullWidth?: boolean;
}): unknown {
  if (!props.id || (!props.value && props.value !== 0)) return null;
  const id = props.id;
  const sanitised = id.replace(/_/g, "-");
  return (
    <div className={`detail-item ${id}`}>
      <span className={`detail-item-title ${sanitised}`}>
        <FormattedMessage id={id} />
        {props.fullWidth ? ":" : ""}
      </span>
      <span className={`detail-item-value ${sanitised}`} title={props.title}>
        {props.value}
      </span>
    </div>
  );
}

/** `ExpandCollapseButton` from `components/Shared/CollapseButton.tsx`. */
export function ExpandCollapseButton(props: {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
}): unknown {
  return (
    <span className="detail-expand-collapse">
      <Button
        className="minimal expand-collapse"
        onClick={(e: { stopPropagation(): void }) => {
          props.setCollapsed(!props.collapsed);
          e.stopPropagation();
        }}
      >
        <Icon icon={props.collapsed ? faChevronDown : faChevronUp} fixedWidth />
      </Button>
    </span>
  );
}

/** `DetailTitle` from `components/Shared/DetailsPage/DetailTitle.tsx`. */
export function DetailTitle(props: {
  name: string;
  classNamePrefix: string;
  children?: unknown;
}): unknown {
  return (
    <h2>
      <span className={`${props.classNamePrefix}-name`}>{props.name}</span>
      {props.children}
    </h2>
  );
}

/** `AliasList` from `components/Shared/DetailsPage/AliasList.tsx`. */
export function AliasList(props: { aliases?: string[] }): unknown {
  if (!props.aliases?.length) return null;
  return (
    <div>
      <span className="alias-head">{props.aliases.join(", ")}</span>
    </div>
  );
}

/** `HeaderImage` from `components/Shared/DetailsPage/HeaderImage.tsx`. */
export function HeaderImage(props: { children?: unknown }): unknown {
  return <div className="detail-header-image">{props.children}</div>;
}
