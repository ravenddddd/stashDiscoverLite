/**
 * Copied from Stash, ui/v2.5/src/components/Shared/DurationInput.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ./stash; props are typed plainly; the timestamp
 * helpers are the plugin's (`lib/format`, the same formatting rules); the
 * reset button and the validation feedback are not drawn — the filter editor
 * has neither, and the field's placeholder names the accepted format;
 * `allowNegative` is not carried.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import { secondsToTimestamp, timestampToSeconds } from "@/lib/format";
import {
  Button,
  ButtonGroup,
  faChevronDown,
  faChevronUp,
  FormControl,
  Icon,
  InputGroup,
  InputGroupAppend,
  React,
} from "../../stash";

const includeMS = true;

export function DurationInput(props: {
  disabled?: boolean;
  value: number | null | undefined;
  setValue(value: number | null): void;
  className?: string;
  placeholder?: string;
}): unknown {
  const [tmpValue, setTmpValue] = React.useState<string | undefined>(undefined);

  function onBlur(): void {
    if (tmpValue !== undefined) {
      const parsed = timestampToSeconds(tmpValue);
      props.setValue(parsed !== null && parsed >= 0 ? parsed : null);
      setTmpValue(undefined);
    }
  }

  function updateValue(next: number | null): void {
    props.setValue(next !== null && next < 0 ? null : next);
  }

  function renderButtons(): unknown {
    if (props.disabled) return undefined;
    return (
      <ButtonGroup vertical>
        <Button
          variant="secondary"
          className="duration-button"
          onClick={() => {
            setTmpValue(undefined);
            updateValue((props.value ?? 0) + 1);
          }}
        >
          <Icon icon={faChevronUp} />
        </Button>
        <Button
          variant="secondary"
          className="duration-button"
          onClick={() => {
            setTmpValue(undefined);
            updateValue(props.value ? props.value - 1 : 0);
          }}
        >
          <Icon icon={faChevronDown} />
        </Button>
      </ButtonGroup>
    );
  }

  const inputValue =
    tmpValue !== undefined
      ? tmpValue
      : props.value !== null && props.value !== undefined
        ? secondsToTimestamp(props.value, includeMS)
        : "";

  const format = "hh:mm:ss.ms";
  const place = props.placeholder ? `${props.placeholder} (${format})` : format;

  return (
    <div className={`duration-input ${props.className ?? ""}`}>
      <InputGroup>
        <FormControl
          className="duration-control text-input"
          disabled={props.disabled}
          value={inputValue}
          onChange={(e: { currentTarget: { value: string } }) =>
            setTmpValue(e.currentTarget.value)
          }
          onBlur={onBlur}
          placeholder={place}
        />
        <InputGroupAppend>{renderButtons()}</InputGroupAppend>
      </InputGroup>
    </div>
  );
}
