/**
 * Copied from Stash, ui/v2.5/src/components/Shared/ClearableInput.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ./stash; cx replaced by a join; optional
 * composition handlers were added so the plugin keeps its IME guard; a
 * `disabled` state with the reason in `title` (the plugin locks the box while
 * only one page of a list is stored). The default export is dropped; every
 * caller uses the named one.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import {
  Button,
  FormControl,
  Icon,
  PatchComponent,
  React,
  faTimes,
  useFocus,
  useIntl,
} from "../../stash";

export const ClearableInput = PatchComponent(
  "ClearableInput",
  (props: {
    className?: string;
    value: string;
    setValue: (value: string) => void;
    onEnter?: () => void;
    focus?: [{ current: HTMLInputElement | null }, () => void];
    placeholder?: string;
    onCompositionStart?: () => void;
    onCompositionEnd?: () => void;
    disabled?: boolean;
    /** Shown on the field: why it cannot be typed in. */
    title?: string;
  }) => {
    const intl = useIntl();
    const [defaultQueryRef, setQueryFocusDefault] = useFocus();
    const [queryRef, setQueryFocus] = props.focus ?? [
      defaultQueryRef,
      setQueryFocusDefault,
    ];
    const queryClearShowing = !!props.value;

    function onChangeQuery(event: { currentTarget: { value: string } }): void {
      props.setValue(event.currentTarget.value);
    }

    function onClearQuery(): void {
      props.setValue("");
      setQueryFocus();
    }

    function onInputKeyDown(event: {
      key: string;
      preventDefault(): void;
    }): void {
      if (event.key === "Escape") {
        queryRef.current?.blur();
      }
      if (event.key === "Enter" && props.onEnter) {
        props.onEnter();
      }
    }

    return (
      <div
        className={
          "clearable-input-group" +
          (props.className ? ` ${props.className}` : "")
        }
      >
        <FormControl
          ref={queryRef}
          placeholder={props.placeholder}
          value={props.value}
          onInput={onChangeQuery}
          onKeyDown={onInputKeyDown}
          onCompositionStart={props.onCompositionStart}
          onCompositionEnd={props.onCompositionEnd}
          className="clearable-text-field"
          disabled={props.disabled}
          title={props.title}
        />
        {queryClearShowing && !props.disabled ? (
          <Button
            variant="secondary"
            onClick={onClearQuery}
            title={intl.formatMessage({ id: "actions.clear" })}
            aria-label={intl.formatMessage({ id: "actions.clear" })}
            className="clearable-text-field-clear"
          >
            <Icon icon={faTimes} />
          </Button>
        ) : null}
      </div>
    );
  }
);
