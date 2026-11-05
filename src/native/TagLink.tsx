// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see; the copy keeps its imports.
/**
 * Copied from Stash, ui/v2.5/src/components/Shared/TagLink.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the react-router `Link` is a plain anchor (plugin roots are
 * outside Stash's router); `TagPopover` is omitted because the catalog stores
 * no tag detail; NavUtils is replaced by ./nav, which reproduces the same
 * query encoding for the two criteria used here.
 */
import { performerScenesUrl, tagScenesUrl } from "./nav";
import { Badge, React } from "./stash";

function CommonLinkComponent(props: {
  link: string;
  className?: string;
  children: unknown;
}): unknown {
  return (
    <Badge
      className={
        "tag-item tag-link" + (props.className ? ` ${props.className}` : "")
      }
      variant="secondary"
    >
      <a href={props.link}>{props.children}</a>
    </Badge>
  );
}

export interface NativePerformer {
  id: string;
  name: string;
  image_path?: string | null;
  disambiguation?: string | null;
}

export function PerformerLink(props: {
  performer: NativePerformer;
  className?: string;
}): unknown {
  return (
    <CommonLinkComponent
      link={performerScenesUrl(props.performer.id, props.performer.name)}
      className={props.className}
    >
      <span>{props.performer.name}</span>
      {props.performer.disambiguation ? (
        <span className="performer-disambiguation">
          {` (${props.performer.disambiguation})`}
        </span>
      ) : null}
    </CommonLinkComponent>
  );
}

export function TagLink(props: {
  tag: { id: string; name: string };
  className?: string;
}): unknown {
  if (!props.tag.id) {
    return (
      <Badge className="tag-item tag-link" variant="secondary">
        <span>{props.tag.name}</span>
      </Badge>
    );
  }
  return (
    <CommonLinkComponent
      link={tagScenesUrl(props.tag.id, props.tag.name)}
      className={props.className}
    >
      {props.tag.name}
    </CommonLinkComponent>
  );
}
