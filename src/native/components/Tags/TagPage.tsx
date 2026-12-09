/**
 * Copied from Stash, ui/v2.5/src/components/Tags/TagDetails/Tag.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the edit/favorite/merging halves are not copied (the plugin
 * never writes Stash's entities); the profile arrives as plain fields. The
 * details panel is its own copy (`TagDetailsPanel.tsx`), as upstream has it.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { defaultEntityImage } from "@/lib/default-image";
import { localImage } from "@/lib/image-cache";
import { discoverTagPath } from "@/lib/url";
import { ExpandCollapseButton } from "../Shared/CollapseButton";
import { DetailImage } from "../Shared/DetailImage";
import { AliasList } from "../Shared/DetailsPage/AliasList";
import { DetailTitle } from "../Shared/DetailsPage/DetailTitle";
import { HeaderImage } from "../Shared/DetailsPage/HeaderImage";
import { FormattedMessage, React, RouterLink } from "../../stash";
import { LoadingIndicator } from "../Shared/LoadingIndicator";
import { TagDetailsPanel, type TagProfile } from "./TagDetailsPanel";

/**
 * `TagPage` from `TagDetails/Tag.tsx`: the header, then the tabs area. The
 * sticky compressed header and the editing half are not copied.
 */
export function TagPage(props: {
  profile: TagProfile;
  /** The record is still on its way. */
  loading?: boolean;
  /** The source the tag belongs to, for the related-tag links. */
  endpoint?: string;
  /** Only on the source: the name carries the cloud marker. */
  sourceOnly?: boolean;
  /** The marker itself, passed in from the feature layer (a ui component). */
  sourceMarker?: unknown;
  /** The tab area: the scene list. */
  children?: unknown;
  /** Drawn beside the title, after the collapse button: the state buttons. */
  titleExtra?: unknown;
  /** Drawn under the details, in Stash's `details-edit` row: the page's actions. */
  detailsActions?: unknown;
}): unknown {
  const profile = props.profile;
  const [collapsed, setCollapsed] = React.useState(false);
  const source = String(profile.image ?? "");
  // The cached copy first, as the performer and studio pages do; native's
  // default tag glyph when the tag has no picture at all.
  const image =
    (source ? localImage(source) : undefined) ||
    source ||
    defaultEntityImage("tag");

  return (
    <div id="tag-page" className="row">
      <div
        className={
          collapsed ? "detail-header collapsed" : "detail-header full-width"
        }
      >
        <div className="detail-container">
          {props.loading ? (
            <LoadingIndicator className="sdl-dp-state" />
          ) : (
            <>
              <HeaderImage>
                <DetailImage
                  className="logo"
                  src={image}
                  alt={profile.name ?? ""}
                />
              </HeaderImage>
              <div className="row">
                <div className="tag-head col">
                  <DetailTitle
                    name={profile.name ?? ""}
                    classNamePrefix="tag"
                    pretitle={props.sourceOnly ? props.sourceMarker : null}
                  >
                    <ExpandCollapseButton
                      collapsed={collapsed}
                      setCollapsed={setCollapsed}
                    />
                    {props.titleExtra}
                  </DetailTitle>
                  <AliasList aliases={profile.aliases} />
                  <TagDetailsPanel
                    profile={profile}
                    endpoint={props.endpoint}
                    fullWidth={!collapsed}
                  />
                  {props.detailsActions ? (
                    <div className="details-edit mb-2 sdl-detail-actions">
                      {props.detailsActions}
                    </div>
                  ) : null}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      <div className="detail-body">
        <div className="tag-body">
          <div className="tag-tabs">{props.children}</div>
        </div>
      </div>
    </div>
  );
}
