/**
 * Copied from Stash, ui/v2.5/src/components/Studios/StudioDetails/Studio.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the edit/favorite/rating/o-counter/background-image halves are
 * not copied (the plugin never writes Stash's entities); the profile arrives
 * as plain fields. The details panel is its own copy
 * (`StudioDetailsPanel.tsx`), as upstream has it.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { appUrl, discoverStudioPath, discoverTagPath } from "@/lib/url";
import { localImage } from "@/lib/image-cache";
import { defaultEntityImage } from "@/lib/default-image";
import { ExpandCollapseButton } from "../Shared/CollapseButton";
import { DetailImage } from "../Shared/DetailImage";
import { AliasList } from "../Shared/DetailsPage/AliasList";
import { DetailTitle } from "../Shared/DetailsPage/DetailTitle";
import { HeaderImage } from "../Shared/DetailsPage/HeaderImage";
import { Badge, FormattedMessage, React, RouterLink } from "../../stash";
import { LoadingIndicator } from "../Shared/LoadingIndicator";
import { StudioDetailsPanel, type StudioProfile } from "./StudioDetailsPanel";

/**
 * `StudioPage` from `StudioDetails/Studio.tsx`: the header, then the tabs
 * area. The sticky compressed header and the editing half are not copied.
 */
export function StudioPage(props: {
  profile: StudioProfile;
  /** The rest of the profile is still on its way. */
  loading?: boolean;
  /** The source the studio belongs to, for the parent link. */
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
  const image = source
    ? (localImage(source) ?? source)
    : defaultEntityImage("studio");

  const loadingBlock = <LoadingIndicator className="sdl-dp-state" />;

  return (
    <div id="studio-page" className="row">
      <div
        className={
          collapsed ? "detail-header collapsed" : "detail-header full-width"
        }
      >
        <div className="detail-container">
          {props.loading ? (
            loadingBlock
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
                <div className="studio-head col">
                  <DetailTitle
                    name={profile.name ?? ""}
                    classNamePrefix="studio"
                    pretitle={props.sourceOnly ? props.sourceMarker : null}
                  >
                    <ExpandCollapseButton
                      collapsed={collapsed}
                      setCollapsed={setCollapsed}
                    />
                    {props.titleExtra}
                  </DetailTitle>
                  <AliasList aliases={profile.aliases} />
                  <StudioDetailsPanel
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
        <div className="studio-body">
          <div className="studio-tabs">{props.children}</div>
        </div>
      </div>
    </div>
  );
}
