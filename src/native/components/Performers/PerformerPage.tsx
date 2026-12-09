/**
 * Copied from Stash, ui/v2.5/src/components/Performers/PerformerDetails/Performer.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the edit/merge/favorite/rating/lightbox halves are not copied
 * (the plugin never writes Stash's entities); the profile arrives as plain
 * fields instead of a GraphQL fragment. The details panel is its own copy
 * (`PerformerDetailsPanel.tsx`), as upstream has it.
 */
import { React } from "../../stash";
import { LoadingIndicator } from "../Shared/LoadingIndicator";
import {
  PerformerDetailsPanel,
  type PerformerProfile,
} from "./PerformerDetailsPanel";
import { ExpandCollapseButton } from "../Shared/CollapseButton";
import { DetailImage } from "../Shared/DetailImage";
import { AliasList } from "../Shared/DetailsPage/AliasList";
import { DetailTitle } from "../Shared/DetailsPage/DetailTitle";
import { HeaderImage } from "../Shared/DetailsPage/HeaderImage";
import { defaultEntityImage } from "@/lib/default-image";
import { localImage } from "@/lib/image-cache";

export interface PerformerDetail {
  name?: string | null;
  image?: string | null;
  gender?: string | null;
  birth_date?: string | null;
  birthdate?: string | null;
  alias_list?: string[] | null;
  aliases?: string[] | null;
  country?: string | null;
  ethnicity?: string | null;
  hair_color?: string | null;
  eye_color?: string | null;
  height_cm?: number | null;
  measurements?: string | null;
  fake_tits?: string | null;
  career_start?: string | null;
  career_end?: string | null;
  tattoos?: string | null;
  piercings?: string | null;
  stash_ids?: Array<{ endpoint?: string; stash_id?: string }> | null;
}

/**
 * `PerformerPage` from `PerformerDetails/Performer.tsx`: the header, then the
 * tabs area. Edit mode, merge, favourite and the lightbox are not copied.
 */
export function PerformerPage(props: {
  profile: PerformerProfile;
  /** The rest of the profile is still on its way. */
  loading?: boolean;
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

  return (
    <div id="performer-page" className="row">
      <div
        className={
          collapsed ? "detail-header collapsed" : "detail-header full-width"
        }
      >
        <div className="detail-container">
          {props.loading ? (
            // The panel is the spinner until every field is in; the tabs
            // below are their own load and keep drawing.
            <LoadingIndicator className="sdl-dp-state" />
          ) : (
            <>
              <HeaderImage>
                <DetailImage
                  className="performer"
                  // The cached copy when the sync already fetched it: the
                  // portrait then arrives with the page instead of a second
                  // later from the source.
                  src={
                    localImage(profile.image) ||
                    profile.image ||
                    defaultEntityImage("performer")
                  }
                  alt={profile.name}
                />
              </HeaderImage>
              <div className="row">
                <div className="performer-head col">
                  <DetailTitle
                    name={profile.name ?? ""}
                    classNamePrefix="performer"
                    pretitle={props.sourceOnly ? props.sourceMarker : null}
                  >
                    <ExpandCollapseButton
                      collapsed={collapsed}
                      setCollapsed={setCollapsed}
                    />
                    {props.titleExtra}
                  </DetailTitle>
                  <AliasList aliases={profile.aliases} />
                  <PerformerDetailsPanel
                    profile={profile}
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
        <div className="performer-body">
          <div className="performer-tabs">{props.children}</div>
        </div>
      </div>
    </div>
  );
}
