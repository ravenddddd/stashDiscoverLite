import { React } from "@/ui/react";
import { FormControl, FormSwitch } from "@/native/stash";

/** `SelectSetting` from Stash: a `Form.Control` rendered as a select. */
export function Select(props: {
  value: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
}): unknown {
  return (
    <FormControl
      className="input-control"
      as="select"
      value={props.value}
      onChange={(event: Event) => {
        props.onChange((event.target as HTMLSelectElement).value);
      }}
    >
      {props.options.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </FormControl>
  );
}

export function Switch(props: {
  id: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}): unknown {
  return (
    <FormSwitch
      id={props.id}
      checked={props.checked}
      disabled={props.disabled}
      onChange={() => props.onChange(!props.checked)}
    />
  );
}

export function TextSetting(props: {
  value: string;
  secret?: boolean;
  onApply: (value: string) => void;
}): unknown {
  const [text, setText] = React.useState(props.value);
  React.useEffect(() => {
    setText(props.value);
  }, [props.value]);
  return (
    <FormControl
      className="input-control"
      type={props.secret ? "password" : "text"}
      value={text}
      onChange={(event: Event) => {
        setText((event.target as HTMLInputElement).value);
      }}
      onBlur={() => props.onApply(text.trim())}
    />
  );
}
