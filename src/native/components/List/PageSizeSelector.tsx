/**
 * Copied from Stash, ui/v2.5/src/components/List/ListFilter.tsx
 * (PageSizeSelector)
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ./stash; the React namespace is used for hooks;
 * handlers are typed structurally.
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
import {
  Button,
  Form,
  FormControl,
  Icon,
  InputGroup,
  InputGroupAppend,
  Overlay,
  PatchComponent,
  Popover,
  React,
  faCheck,
  useFocus,
  useIntl,
  useStopWheelScroll,
} from "../../stash";

const PAGE_SIZE_OPTIONS = ["20", "40", "60", "120", "250", "500", "1000"];

export const PageSizeSelector = PatchComponent(
  "PageSizeSelector",
  (props: { pageSize: number; setPageSize: (pageSize: number) => void }) => {
    const intl = useIntl();
    const perPageSelect = React.useRef<HTMLSelectElement | null>(null);
    const [perPageInput, perPageFocus] = useFocus();
    const [customPageSizeShowing, setCustomPageSizeShowing] =
      React.useState(false);

    React.useEffect(() => {
      if (customPageSizeShowing) perPageFocus();
    }, [customPageSizeShowing, perPageFocus]);

    useStopWheelScroll(perPageInput);

    const pageSizeOptions = React.useMemo(() => {
      const ret = PAGE_SIZE_OPTIONS.map((option) => ({
        label: option,
        value: option,
      }));
      const currentPerPage = props.pageSize.toString();
      if (!ret.find((option) => option.value === currentPerPage)) {
        ret.push({ label: currentPerPage, value: currentPerPage });
        ret.sort((a, b) => parseInt(a.value, 10) - parseInt(b.value, 10));
      }
      ret.push({
        label: `${intl.formatMessage({ id: "custom" })}...`,
        value: "custom",
      });
      return ret;
    }, [intl, props.pageSize]);

    function onChangePageSize(value: string): void {
      if (value === "custom") {
        setTimeout(() => setCustomPageSizeShowing(true), 0);
        return;
      }
      setCustomPageSizeShowing(false);
      const parsed = parseInt(value, 10);
      if (Number.isNaN(parsed) || parsed <= 0) return;
      props.setPageSize(parsed);
    }

    return (
      <div className="page-size-selector">
        <FormControl
          as="select"
          ref={perPageSelect}
          onChange={(event: { target: { value: string } }) =>
            onChangePageSize(event.target.value)
          }
          value={props.pageSize.toString()}
          className="btn-secondary"
        >
          {pageSizeOptions.map((option) => (
            <option value={option.value} key={option.value}>
              {option.label}
            </option>
          ))}
        </FormControl>
        <Overlay
          target={perPageSelect.current}
          show={customPageSizeShowing}
          placement="bottom"
          rootClose
          onHide={() => setCustomPageSizeShowing(false)}
        >
          <Popover id="custom_pagesize_popover">
            <Form inline>
              <InputGroup>
                <FormControl
                  type="number"
                  min={1}
                  className="text-input"
                  ref={perPageInput}
                  onKeyDown={(event: {
                    key: string;
                    preventDefault(): void;
                  }) => {
                    if (event.key === "Enter") {
                      onChangePageSize(
                        String(perPageInput.current?.value ?? "")
                      );
                      event.preventDefault();
                    }
                  }}
                />
                <InputGroupAppend>
                  <Button
                    variant="primary"
                    onClick={() =>
                      onChangePageSize(
                        String(perPageInput.current?.value ?? "")
                      )
                    }
                  >
                    <Icon icon={faCheck} />
                  </Button>
                </InputGroupAppend>
              </InputGroup>
            </Form>
          </Popover>
        </Overlay>
      </div>
    );
  }
);
