// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Copied from Stash, ui/v2.5/src/components/Studios/StudioDetails/StudioDetailsPanel.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the profile arrives as plain fields instead of a GraphQL
 * fragment; the parent row and the stash-id rows link to the plugin's own
 * studio pages; the tag badges keep Stash's `Shared/TagLink` mark-up (a
 * `tag-item tag-link` badge) but build their href from the plugin's routes.
 */
import { appUrl, discoverStudioPath, discoverTagPath } from "@/lib/url";
import { Badge, React, RouterLink } from "../../stash";
import { DetailItem } from "../Shared/DetailItem";
import { StashIdPill, type StashID } from "../Shared/StashIdPill";

export interface StudioProfile {
  name?: string;
  image?: string;
  aliases?: string[];
  details?: string | null;
  urls?: string[];
  /**
   * The parent studio, when there is one. `id` is the local Stash id (the
   * profile came from the library) and `boxId` the same studio's id on the
   * source; the plugin page is keyed by the box one.
   */
  parent?: { id?: string; name?: string; boxId?: string } | null;
  /** The local studio's tags; a source-only studio has none. */
  tags?: Array<{ id?: string; name?: string; boxId?: string }>;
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
            linkType="studios"
          />
        </li>
      ))}
    </ul>
  );
}

export function StudioDetailsPanel(props: {
  profile: StudioProfile;
  endpoint?: string;
  fullWidth?: boolean;
}): unknown {
  const profile = props.profile;
  const urls = (profile.urls ?? []).filter(Boolean);
  const tags = (profile.tags ?? []).filter((tag) => tag?.name);

  return (
    <div className="detail-group">
      <DetailItem
        id="details"
        value={profile.details}
        fullWidth={props.fullWidth}
      />
      {urls.length ? (
        <DetailItem
          id="urls"
          fullWidth={props.fullWidth}
          value={
            <ul className="pl-0">
              {urls.map((url) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noreferrer">
                    {url}
                  </a>
                </li>
              ))}
            </ul>
          }
        />
      ) : null}
      <DetailItem
        id="parent_studios"
        fullWidth={props.fullWidth}
        value={
          profile.parent?.name && profile.parent.id ? (
            <RouterLink
              to={
                profile.parent.boxId
                  ? discoverStudioPath(profile.parent.boxId, props.endpoint)
                  : `/studios/${encodeURIComponent(profile.parent.id)}`
              }
            >
              {profile.parent.name}
            </RouterLink>
          ) : (
            ""
          )
        }
      />
      {tags.length ? (
        <DetailItem
          id="tags"
          fullWidth={props.fullWidth}
          value={
            <ul className="pl-0">
              {tags.map((tag) => (
                <li key={tag.id || tag.name}>
                  <Badge variant="secondary" className="tag-item tag-link">
                    <a
                      href={appUrl(
                        tag.boxId
                          ? discoverTagPath(tag.boxId, props.endpoint)
                          : `/tags/${String(tag.id ?? "")}`
                      )}
                    >
                      {tag.name}
                    </a>
                  </Badge>
                </li>
              ))}
            </ul>
          }
        />
      ) : null}
      <DetailItem
        id="stash_ids"
        value={stashIdList(profile.stashIds)}
        fullWidth={props.fullWidth}
      />
    </div>
  );
}
