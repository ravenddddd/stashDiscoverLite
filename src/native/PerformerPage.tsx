/**
 * The performer detail page, copied from Stash.
 *
 * Upstream: https://github.com/stashapp/stash
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE)
 *
 * Sources:
 *   ui/v2.5/src/components/Performers/PerformerDetails/Performer.tsx
 *   ui/v2.5/src/components/Performers/PerformerDetails/PerformerDetailsPanel.tsx
 *   ui/v2.5/src/components/Shared/DetailItem.tsx
 *   ui/v2.5/src/components/Shared/DetailsPage/{DetailTitle,AliasList,HeaderImage}.tsx
 *   ui/v2.5/src/components/Shared/CountryFlag.tsx
 *   ui/v2.5/src/index.scss (.detail-header, .detail-group, .detail-item, ...)
 *
 * Adaptations: the edit/merge/favorite/rating/lightbox halves are not copied
 * (the plugin never writes Stash's entities); the profile arrives as plain
 * fields instead of a GraphQL fragment; the country name is the value Stash
 * stores (the plugin has no localised country table); gender labels come from
 * the plugin's own catalog.
 */
import { FormattedMessage, React, Spinner, useIntl } from "./stash";
import {
  AliasList,
  DetailImage,
  DetailItem,
  DetailTitle,
  ExpandCollapseButton,
  HeaderImage,
  SourceCloud,
  type StashID,
} from "./details";
import { CountryFlag } from "./CountryFlag";
import { defaultEntityImage } from "@/lib/default-image";
import { localImage } from "@/lib/image-cache";
import { StashIdPill } from "./StashIdPill";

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

export interface PerformerProfile {
  name?: string;
  image?: string;
  gender?: string | null;
  birthDate?: string | null;
  country?: string | null;
  aliases?: string[];
  ethnicity?: string | null;
  hairColor?: string | null;
  eyeColor?: string | null;
  heightCm?: number | null;
  measurements?: string | null;
  fakeTits?: string | null;
  tattoos?: string | null;
  piercings?: string | null;
  careerStart?: string | null;
  careerEnd?: string | null;
  /** The source links the local performer carries. */
  stashIds?: StashID[];
}

/** `TextUtils.age` from `utils/text.ts`. */
function ageOf(birthDate: string | null | undefined): string {
  if (!birthDate) return "";
  const born = new Date(birthDate);
  if (Number.isNaN(born.getTime())) return "";
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  const monthDelta = now.getMonth() - born.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && now.getDate() < born.getDate())) {
    age--;
  }
  return age >= 0 && age < 130 ? String(age) : "";
}

/** `renderStashIDs` from `PerformerDetailsPanel.tsx`. */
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
            linkType="performers"
          />
        </li>
      ))}
    </ul>
  );
}

/** `PerformerDetailsPanel`, with the fields the catalog carries. */
function PerformerDetailsPanel(props: { profile: PerformerProfile }): unknown {
  const profile = props.profile;
  return (
    <div className="detail-group">
      {profile.gender ? (
        <DetailItem
          id="gender"
          value={<FormattedMessage id={`gender_types.${profile.gender}`} />}
        />
      ) : null}
      <DetailItem
        id="age"
        value={ageOf(profile.birthDate)}
        title={profile.birthDate ?? undefined}
      />
      {profile.country ? (
        <DetailItem
          id="country"
          value={
            <CountryFlag
              country={profile.country}
              className="mr-2"
              includeName
            />
          }
        />
      ) : null}
      <DetailItem id="ethnicity" value={profile.ethnicity} />
      <DetailItem id="hair_color" value={profile.hairColor} />
      <DetailItem id="eye_color" value={profile.eyeColor} />
      <DetailItem
        id="height"
        value={profile.heightCm ? `${profile.heightCm} cm` : ""}
      />
      <DetailItem id="measurements" value={profile.measurements} />
      <DetailItem id="fake_tits" value={profile.fakeTits} />
      <DetailItem id="tattoos" value={profile.tattoos} />
      <DetailItem id="piercings" value={profile.piercings} />
      <DetailItem
        id="career_length"
        value={
          profile.careerStart || profile.careerEnd
            ? `${profile.careerStart ?? ""} - ${profile.careerEnd ?? ""}`
            : ""
        }
      />
      {/* Last, as `PerformerDetailsPanel.tsx` renders it (after tags). */}
      <DetailItem id="stash_ids" value={stashIdList(profile.stashIds)} />
    </div>
  );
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
  /** The tab area: the scene list. */
  children?: unknown;
  /** Drawn beside the title, after the collapse button: the state buttons. */
  titleExtra?: unknown;
  /** Drawn under the details, in Stash's `details-edit` row: the page's actions. */
  detailsActions?: unknown;
}): unknown {
  const profile = props.profile;
  const [collapsed, setCollapsed] = React.useState(false);
  // Stash's own sentence; the plugin catalogs only answer when an older host
  // does not expose react-intl.
  const intl = useIntl();
  const nativeLoading = intl.formatMessage({ id: "loading.generic" });
  const loadingText =
    nativeLoading === "loading.generic" ? "Loading…" : nativeLoading;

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
            <div className="LoadingIndicator sdr-dp-state">
              <Spinner animation="border" role="status">
                <span className="sr-only">{loadingText}</span>
              </Spinner>
              <h4 className="LoadingIndicator-message">{loadingText}</h4>
            </div>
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
                    pretitle={props.sourceOnly ? <SourceCloud /> : null}
                  >
                    <ExpandCollapseButton
                      collapsed={collapsed}
                      setCollapsed={setCollapsed}
                    />
                    {props.titleExtra}
                  </DetailTitle>
                  <AliasList aliases={profile.aliases} />
                  <PerformerDetailsPanel profile={profile} />
                  {props.detailsActions ? (
                    <div className="details-edit mb-2 sdr-detail-actions">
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
