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
  /** Called with the card element, which anchors the floating profile card. */
  onOpen(element: HTMLElement): void;
}): unknown {
  const performer = props.performer;
  const name = performer.name ?? "";
  const gender = String(performer.gender ?? "").toUpperCase();
  const image = performer.image ?? "";
  const ref = React.useRef<HTMLDivElement | null>(null);

  const open = () => {
    if (ref.current) props.onOpen(ref.current);
  };

  return (
    <div
      ref={ref}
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
        onClick={open}
      />
    </div>
  );
}
