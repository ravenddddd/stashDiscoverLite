// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Copied from Stash, ui/v2.5/src/components/Tags/TagDetails/TagDetailsPanel.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the profile arrives as plain fields instead of a GraphQL
 * fragment; a stash-box tag has no parents or children, so those rows only
 * appear for a tag in the library. They are plain links, not native's
 * `TagLink` badges: a tag linked to the source opens this plugin's tag page,
 * and only a local-only tag falls back to Stash's own. The stash-id rows use
 * the copied `StashIdPill`.
 */
import { discoverTagPath } from "@/lib/url";
import { React, RouterLink } from "../../stash";
import { DetailItem } from "../Shared/DetailItem";
import { StashIdPill, type StashID } from "../Shared/StashIdPill";

export interface TagProfile {
  name?: string;
  /** The local tag's logo; a stash-box tag has none. */
  image?: string;
  description?: string | null;
  aliases?: string[];
  parents?: Array<{ id?: string; name?: string; boxId?: string }>;
  children?: Array<{ id?: string; name?: string; boxId?: string }>;
  stashIds?: StashID[];
}

/** `renderStashIDs` from the same upstream file. */
function stashIdList(ids: StashID[] | undefined): unknown {
  if (!ids?.length) return null;
  return (
    <ul className="pl-0">
      {ids.map((id) => (
        <li key={id.stash_id} className="row no-gutters">
          <StashIdPill
            endpoint={id.endpoint}
            endpointName={id.name || id.endpoint}
            stashId={id.stash_id}
            linkType="tags"
          />
        </li>
      ))}
    </ul>
  );
}

/**
 * One related tag: the plugin's tag page for a box-linked tag, Stash's own
 * for a local-only one.
 */
function TagLinks(props: {
  tags?: Array<{ id?: string; name?: string; boxId?: string }>;
  endpoint?: string;
}): unknown {
  const tags = (props.tags ?? []).filter((tag) => tag?.name);
  if (!tags.length) return null;
  return (
    <ul className="pl-0">
      {tags.map((tag) => (
        <li key={tag.id || tag.name}>
          {tag.boxId ? (
            <RouterLink to={discoverTagPath(tag.boxId, props.endpoint)}>
              {tag.name}
            </RouterLink>
          ) : tag.id ? (
            <RouterLink to={`/tags/${encodeURIComponent(tag.id)}`}>
              {tag.name}
            </RouterLink>
          ) : (
            tag.name
          )}
        </li>
      ))}
    </ul>
  );
}

export function TagDetailsPanel(props: {
  profile: TagProfile;
  endpoint?: string;
  fullWidth?: boolean;
}): unknown {
  const profile = props.profile;
  // `DetailItem` skips an empty value, so a row is only handed an element
  // when it has something to draw — as Stash's `renderParentsField` does.
  const parents = (profile.parents ?? []).filter((tag) => tag?.name);
  const children = (profile.children ?? []).filter((tag) => tag?.name);
  return (
    <div className="detail-group">
      <DetailItem
        id="description"
        value={profile.description}
        fullWidth={props.fullWidth}
      />
      <DetailItem
        id="parent_tags"
        value={
          parents.length ? (
            <TagLinks tags={parents} endpoint={props.endpoint} />
          ) : undefined
        }
        fullWidth={props.fullWidth}
      />
      <DetailItem
        id="sub_tags"
        value={
          children.length ? (
            <TagLinks tags={children} endpoint={props.endpoint} />
          ) : undefined
        }
        fullWidth={props.fullWidth}
      />
      <DetailItem
        id="stash_ids"
        value={stashIdList(profile.stashIds)}
        fullWidth={props.fullWidth}
      />
    </div>
  );
}
