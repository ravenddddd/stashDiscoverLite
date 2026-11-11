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
}): unknown {
  const [text, setText] = React.useState(props.value);
  React.useEffect(() => {
    setText(props.value);
  }, [props.value]);
  return (
    <span className="sdr-number-input">
      <FormControl
        className="input-control"
        type="number"
        min={0}
        value={text}
        onChange={(event: Event) => {
          setText((event.target as HTMLInputElement).value);
        }}
        onBlur={() => {
          const parsed = Number.parseInt(text, 10);
          props.onApply(Number.isFinite(parsed) && parsed >= 0 ? parsed : 0);
          // Show the committed value, not the text typed: the parent may
          // clamp it (0 becomes a default), and a re-render that keeps the
          // same value would otherwise leave the discarded text in place.
          setText(props.value);
        }}
      />
      {props.unit ? (
        <span className="sdr-number-unit">{props.unit}</span>
      ) : null}
    </span>
  );
}
