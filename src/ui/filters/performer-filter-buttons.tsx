/**
 * The performers view's discovery filters, as the scenes toolbar's 34px
 * icon buttons: the library, the gender bucket and the other genders.
 *
 * The gender button cycles male → female → both; its glyph says which bucket
 * is on screen and its tooltip names it. The other two are plain switches.
 * The local list's library switch is a fact of the list, not a choice, so it
 * is drawn on and disabled with its own sentence — the same shape the cache
 * switch uses when a surface is cache-only by nature.
 */
import type {
  PerformerFilter,
  PerformerGender,
} from "@/config/performer-filter";
import { inclusionLabel } from "@/config/filter-labels";
import { genderLabel, nextPerformerGender } from "@/config/performer-filter";
import { t } from "@/lib/i18n";
import {
  faBox,
  faMars,
  faTransgender,
  faVenus,
  faVenusMars,
} from "@/native/stash";
import { IconToggle } from "./icon-toggle";
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "@/ui/react";

const GENDER_ICON = {
  female: faVenus,
  male: faMars,
  both: faVenusMars,
} as const;

export function PerformerGenderButton(props: {
  gender: PerformerGender;
  /** The criterion is not one of the buckets this pair can draw. */
  frozen?: boolean;
  onSelect(gender: PerformerGender): void;
}): unknown {
  const label = genderLabel(props.gender);
  return (
    <IconToggle
      icon={GENDER_ICON[props.gender]}
      label={label}
      variant={props.gender === "both" ? "primary" : "secondary"}
      pressed={props.gender !== "both"}
      dataAttr="data-sdl-performer-gender"
      dataValue={props.gender}
      frozen={props.frozen}
      onClick={() =>
        props.onSelect(
          props.frozen ? props.gender : nextPerformerGender(props.gender)
        )
      }
    />
  );
}

export function PerformerTransButton(props: {
  trans: boolean;
  /** The gender criterion is not one of the buckets this pair can draw. */
  frozen?: boolean;
  onSelect(trans: boolean): void;
}): unknown {
  const label = inclusionLabel(props.trans, "sdl.filter.performer.transgender");
  return (
    <IconToggle
      icon={faTransgender}
      label={label}
      variant={props.trans ? "primary" : "secondary"}
      pressed={props.trans}
      dataAttr="data-sdl-performer-trans"
      dataValue={props.trans ? "1" : "0"}
      frozen={props.frozen}
      onClick={() => props.onSelect(props.frozen ? props.trans : !props.trans)}
    />
  );
}

export function PerformerLibraryButton(props: {
  lib: boolean;
  locked?: boolean;
  /** The criterion is not a shape this switch can draw. */
  frozen?: boolean;
  onSelect(lib: boolean): void;
}): unknown {
  const label = props.locked
    ? t("sdl.filter.performer.lib.locked")
    : inclusionLabel(props.lib, "sdl.filter.performer.owned");
  return (
    <IconToggle
      icon={faBox}
      label={label}
      variant={props.locked || props.lib ? "primary" : "secondary"}
      pressed={props.locked || props.lib}
      frozen={props.locked ? false : props.frozen}
      disabled={props.locked}
      dataAttr="data-sdl-performer-lib"
      dataValue={props.locked || props.lib ? "1" : "0"}
      onClick={
        props.locked
          ? undefined
          : () => props.onSelect(props.frozen ? props.lib : !props.lib)
      }
    />
  );
}

/** The three controls, in the toolbar's order. */
export function PerformerFilterButtons(props: {
  filter: PerformerFilter;
  /** The local list holds library performers by definition. */
  libraryLocked?: boolean;
  /** The gender criterion is not one of the buckets the pair can draw. */
  genderFrozen?: boolean;
  /** The library criterion is not a shape the switch can draw. */
  libraryFrozen?: boolean;
  onGender(gender: PerformerGender): void;
  onTrans(trans: boolean): void;
  onLibrary(lib: boolean): void;
}): unknown {
  return (
    <>
      <PerformerLibraryButton
        lib={props.filter.lib}
        locked={props.libraryLocked}
        frozen={props.libraryFrozen}
        onSelect={props.onLibrary}
      />
      <PerformerGenderButton
        gender={props.filter.gender}
        frozen={props.genderFrozen}
        onSelect={props.onGender}
      />
      <PerformerTransButton
        trans={props.filter.trans}
        frozen={props.genderFrozen}
        onSelect={props.onTrans}
      />
    </>
  );
}
