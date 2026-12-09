/**
 * Copied from Stash, ui/v2.5/src/components/Performers/PerformerDetails/PerformerDetailsPanel.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: the profile arrives as plain fields instead of a GraphQL
 * fragment; only the fields the catalog carries are drawn; the stash-id rows
 * use the copied `StashIdPill`; the age comes from the plugin's `ageAtDate`
 * (which reproduces `TextUtils.age`, defaulting to today); gender labels come
 * from the host's intl first.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { ageAtDate } from "@/lib/performer-text";
import { FormattedMessage, React } from "../../stash";
import { CountryFlag } from "../Shared/CountryFlag";
import { DetailItem } from "../Shared/DetailItem";
import { StashIdPill, type StashID } from "../Shared/StashIdPill";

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
            linkType="performers"
          />
        </li>
      ))}
    </ul>
  );
}

export function PerformerDetailsPanel(props: {
  profile: PerformerProfile;
  fullWidth?: boolean;
}): unknown {
  const profile = props.profile;
  return (
    <div className="detail-group">
      {profile.gender ? (
        <DetailItem
          fullWidth={props.fullWidth}
          id="gender"
          value={<FormattedMessage id={`gender_types.${profile.gender}`} />}
        />
      ) : null}
      <DetailItem
        fullWidth={props.fullWidth}
        id="age"
        value={ageAtDate(profile.birthDate, undefined)}
        title={profile.birthDate ?? undefined}
      />
      {profile.country ? (
        <DetailItem
          fullWidth={props.fullWidth}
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
      <DetailItem
        fullWidth={props.fullWidth}
        id="ethnicity"
        value={profile.ethnicity}
      />
      <DetailItem
        fullWidth={props.fullWidth}
        id="hair_color"
        value={profile.hairColor}
      />
      <DetailItem
        fullWidth={props.fullWidth}
        id="eye_color"
        value={profile.eyeColor}
      />
      <DetailItem
        fullWidth={props.fullWidth}
        id="height"
        value={profile.heightCm ? `${profile.heightCm} cm` : ""}
      />
      <DetailItem
        fullWidth={props.fullWidth}
        id="measurements"
        value={profile.measurements}
      />
      <DetailItem
        fullWidth={props.fullWidth}
        id="fake_tits"
        value={profile.fakeTits}
      />
      <DetailItem
        fullWidth={props.fullWidth}
        id="tattoos"
        value={profile.tattoos}
      />
      <DetailItem
        fullWidth={props.fullWidth}
        id="piercings"
        value={profile.piercings}
      />
      <DetailItem
        fullWidth={props.fullWidth}
        id="career_length"
        value={
          profile.careerStart || profile.careerEnd
            ? `${profile.careerStart ?? ""} - ${profile.careerEnd ?? ""}`
            : ""
        }
      />
      {/* Last, as the upstream panel renders it (after tags). */}
      <DetailItem
        fullWidth={props.fullWidth}
        id="stash_ids"
        value={stashIdList(profile.stashIds)}
      />
    </div>
  );
}
