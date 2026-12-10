/**
 * A number input that applies on blur, like the lookback field.
 *
 * Two settings pages use it — the plugin settings' window and the image
 * cache's budget — so the "type, leave, apply" behaviour is written once.
 *
 * `unit` is plain text after the field, not a Bootstrap input-group addon:
 * Stash's theme leaves `.input-group-text` as Bootstrap's light chip
 * (#e9ecef), and no native setting has one. Its own numeric settings put the
 * unit in the heading; this keeps the heading short where it would crowd the
 * description.
 */
import { FormControl } from "@/native/stash";
import { React } from "@/ui/react";

export function NumberInput(props: {
  value: string;
  onApply: (value: number) => void;
  unit?: string;
  /** A control that belongs with a switch that is off. */
  disabled?: boolean;
}): unknown {
  const [text, setText] = React.useState(props.value);
  React.useEffect(() => {
    setText(props.value);
  }, [props.value]);
  return (
    <span className="sdl-number-input">
      <FormControl
        className="input-control"
        type="number"
        min={0}
        disabled={props.disabled}
        value={text}
        onChange={(event: Event) => {
          setText((event.target as HTMLInputElement).value);
        }}
        onBlur={() => {
          const parsed = Number.parseInt(text, 10);
          // Empty or unreadable is not zero: keep the stored value instead
          // of writing one the control never showed.
          if (Number.isFinite(parsed) && parsed >= 0) props.onApply(parsed);
          // Show the committed value, not the text typed: the parent clamps
          // it (0 becomes the registry's minimum), and a re-render that keeps
          // the same value would otherwise leave the discarded text in place.
          setText(props.value);
        }}
      />
      {props.unit ? (
        <span className="sdl-number-unit">{props.unit}</span>
      ) : null}
    </span>
  );
}
