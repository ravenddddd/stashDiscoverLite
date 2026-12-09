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
import { genderLabel, nextPerformerGender } from "@/config/performer-filter";

export { genderLabel };
import { t } from "@/lib/i18n";
import {
  Button,
  faBox,
  faMars,
  faTransgender,
  faVenus,
  faVenusMars,
  Icon,
} from "@/native/stash";
import { Tip } from "@/ui/tip";
// biome-ignore lint/correctness/noUnusedImports: required by the JSX transform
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
    <Tip label={label}>
      <Button
        variant={props.gender === "both" ? "primary" : "secondary"}
        className={
          "sdl-toggle-btn" + (props.frozen ? " sdl-toggle-frozen" : "")
        }
        data-sdl-performer-gender={props.gender}
        aria-pressed={props.gender !== "both"}
        aria-label={label}
        onClick={() =>
          props.onSelect(
            props.frozen ? props.gender : nextPerformerGender(props.gender)
          )
        }
      >
        <Icon icon={GENDER_ICON[props.gender]} />
      </Button>
    </Tip>
  );
}

export function PerformerTransButton(props: {
  trans: boolean;
  /** The gender criterion is not one of the buckets this pair can draw. */
  frozen?: boolean;
  onSelect(trans: boolean): void;
}): unknown {
  const label = t(
    props.trans
      ? "sdl.filter.performer.trans.on"
      : "sdl.filter.performer.trans.off"
  );
  return (
    <Tip label={label}>
      <Button
        variant={props.trans ? "primary" : "secondary"}
        className={
          "sdl-toggle-btn" + (props.frozen ? " sdl-toggle-frozen" : "")
        }
        data-sdl-performer-trans={props.trans ? "1" : "0"}
        aria-pressed={props.trans}
        aria-label={label}
        onClick={() =>
          props.onSelect(props.frozen ? props.trans : !props.trans)
        }
      >
        <Icon icon={faTransgender} />
      </Button>
    </Tip>
  );
}

export function PerformerLibraryButton(props: {
  lib: boolean;
  locked?: boolean;
  /** The criterion is not a shape this switch can draw. */
  frozen?: boolean;
  onSelect(lib: boolean): void;
}): unknown {
  const label = t(
    props.locked
      ? "sdl.filter.performer.lib.locked"
      : props.lib
        ? "sdl.filter.performer.lib.on"
        : "sdl.filter.performer.lib.off"
  );
  return (
    <Tip label={label}>
      {props.locked ? (
        // A disabled Bootstrap button swallows pointer events, so the tooltip
        // hangs on this wrapper instead of the button itself.
        <span className="sdl-locked-toggle">
          <Button
            variant="primary"
            className="sdl-toggle-btn"
            data-sdl-performer-lib="1"
            aria-pressed={true}
            aria-label={label}
            disabled
          >
            <Icon icon={faBox} />
          </Button>
        </span>
      ) : (
        <Button
          variant={props.lib ? "primary" : "secondary"}
          className={
            "sdl-toggle-btn" + (props.frozen ? " sdl-toggle-frozen" : "")
          }
          data-sdl-performer-lib={props.lib ? "1" : "0"}
          aria-pressed={props.lib}
          aria-label={label}
          onClick={() => props.onSelect(props.frozen ? props.lib : !props.lib)}
        >
          <Icon icon={faBox} />
        </Button>
      )}
    </Tip>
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
