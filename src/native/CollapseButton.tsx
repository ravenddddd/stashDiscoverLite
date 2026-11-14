// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see.
/**
 * Copied from Stash, ui/v2.5/src/components/Shared/CollapseButton.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ./stash; props are typed plainly (the plugin's
 * React shim has no `FC`/`PropsWithChildren`), and `ExpandCollapseButton` is
 * not copied — nothing in the plugin draws it.
 */
import {
  Button,
  Collapse,
  faChevronDown,
  faChevronRight,
  Icon,
  React,
} from "./stash";

interface IProps {
  className?: string;
  text: unknown;
  collapseProps?: Record<string, unknown>;
  outsideCollapse?: unknown;
  onOpenChanged?: (open: boolean) => void;
  open?: boolean;
  children?: unknown;
}

export function CollapseButton(props: IProps): unknown {
  const [open, setOpen] = React.useState(props.open ?? false);

  function toggleOpen(): void {
    const next = !open;
    setOpen(next);
    props.onOpenChanged?.(next);
  }

  React.useEffect(() => {
    if (props.open !== undefined) setOpen(props.open);
  }, [props.open]);

  return (
    <div className={props.className}>
      <div className="collapse-header">
        <Button
          onClick={() => toggleOpen()}
          className="minimal collapse-button"
        >
          <Icon icon={open ? faChevronDown : faChevronRight} fixedWidth />
          <span>{props.text}</span>
        </Button>
      </div>
      {props.outsideCollapse}
      <Collapse in={open} {...props.collapseProps}>
        <div>{props.children}</div>
      </Collapse>
    </div>
  );
}
