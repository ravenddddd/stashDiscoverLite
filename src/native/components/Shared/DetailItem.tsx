/**
 * Copied from Stash, ui/v2.5/src/components/Shared/DetailItem.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../../stash; props are typed plainly (the
 * plugin's React shim has no `FC`/`ReactNode` types).
 */
// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
import { FormattedMessage, React } from "../../stash";

/** One labelled field in a detail group. */
export function DetailItem(props: {
  id?: string | null;
  className?: string;
  label?: unknown;
  value?: unknown;
  labelTitle?: string;
  title?: string;
  fullWidth?: boolean;
  showEmpty?: boolean;
}): unknown {
  const showEmpty = props.showEmpty ?? false;
  if (!props.id || (!showEmpty && (!props.value || props.value === "Na"))) {
    return null;
  }
  const id = props.id;
  const message = props.label ?? <FormattedMessage id={id} />;
  const sanitised = id.replace(/_/g, "-");
  return (
    <div className={`detail-item ${id} ${props.className ?? ""}`}>
      <span
        className={`detail-item-title ${sanitised}`}
        title={props.labelTitle}
      >
        {message}
        {props.fullWidth ? ":" : ""}
      </span>
      <span className={`detail-item-value ${sanitised}`} title={props.title}>
        {props.value}
      </span>
    </div>
  );
}
