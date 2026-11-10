/**
 * A number input that applies on blur, like the lookback field.
 *
 * Two settings pages use it — the plugin settings' window and the image
 * cache's budget — so the "type, leave, apply" behaviour is written once.
 */
import { FormControl } from "@/native/stash";
import { React } from "@/ui/react";

export function NumberInput(props: {
  value: string;
  onApply: (value: number) => void;
}): unknown {
  const [text, setText] = React.useState(props.value);
  React.useEffect(() => {
    setText(props.value);
  }, [props.value]);
  return (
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
      }}
    />
  );
}
