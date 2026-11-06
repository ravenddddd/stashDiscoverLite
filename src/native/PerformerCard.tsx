// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * A scene's performer, drawn as Stash's native grid card.
 *
 * Adapted from Stash's Performers/PerformerCard.tsx (revision
 * 9e9ad972643320e737c711884f10e4285f0f3a88, AGPL-3.0): the favourite overlay,
 * the country badge, the scene-count popovers and the link to a local performer
 * page are left out — these performers live on the source, not in the library.
 * The remaining markup is GridCard > thumbnail image + title with the gender
 * icon, so the card looks and sizes like the native one.
 */
import { t } from "@/lib/i18n";
import { ageAtDate } from "@/lib/performer-text";
import { GridCard } from "./GridCard";
import {
  Icon,
  React,
  faMars,
  faNonBinary,
  faTransgenderAlt,
  faVenus,
} from "./stash";

export interface PerformerCardData {
  id?: string | number;
  name?: string | null;
  gender?: string | null;
  image?: string | null;
  birthDate?: string | null;
  country?: string | null;
}

function genderIcon(gender: string | null | undefined): unknown {
  switch (String(gender ?? "").toUpperCase()) {
    case "MALE":
      return faMars;
    case "FEMALE":
      return faVenus;
    case "NON_BINARY":
      return faNonBinary;
    default:
      return faTransgenderAlt;
  }
}

function genderTitle(gender: string): string {
  switch (gender) {
    case "MALE":
      return t("gender.male");
    case "FEMALE":
      return t("gender.female");
    case "NON_BINARY":
      return t("gender.nonBinary");
    default:
      return t("gender.transgender");
  }
}

export function PerformerCard(props: {
  performer: PerformerCardData;
  /** The scene's date, for the "age at production" line. */
  ageFromDate?: string;
  /** Opens the performer on the source. */
  onOpen(): void;
}): unknown {
  const performer = props.performer;
  const name = performer.name ?? "";
  const gender = String(performer.gender ?? "").toUpperCase();
  const image = performer.image ?? "";
  const country = String(performer.country ?? "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 2);
  const age = ageAtDate(performer.birthDate, props.ageFromDate);

  const open = () => props.onOpen();

  return (
    <div
      className="sdr-performer-tile"
      onClick={(event: { stopPropagation(): void }) => {
        event.stopPropagation();
        open();
      }}
    >
      <GridCard
        className="performer-card"
        url="#"
        title={name}
        pretitleIcon={
          gender ? (
            <span title={genderTitle(gender)}>
              <Icon
                data-gender={gender}
                className="gender-icon"
                icon={genderIcon(gender)}
              />
            </span>
          ) : null
        }
        image={
          image ? (
            <img
              loading="lazy"
              className="performer-card-image"
              alt={name}
              src={image}
            />
          ) : (
            <div className="performer-card-image sdr-performer-tile-empty" />
          )
        }
        overlays={
          country ? (
            <span className="sdr-performer-country">
              <span
                className={`performer-card__country-flag fi fi-${country.toLowerCase()}`}
              />
              <span className="performer-card__country-string">{country}</span>
            </span>
          ) : null
        }
        details={
          age ? (
            <div className="performer-card__age">
              {t("performerCard.ageAtProduction", { age })}
            </div>
          ) : null
        }
        onClick={open}
      />
    </div>
  );
}
