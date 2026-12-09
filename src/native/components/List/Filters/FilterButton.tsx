/**
 * Copied from Stash, ui/v2.5/src/components/List/Filters/FilterButton.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ../stash; props are typed plainly (the plugin's
 * React shim has no `FC`), and the default title goes through the guarded
 * intl so it reads the host's word in both roots.
 */
// biome-ignore lint/correctness/noUnusedImports: used by the classic JSX transform
import { React } from "../../../stash";
import { Badge, Button, faFilter, Icon, useIntl } from "../../../stash";

export function FilterButton(props: {
  count?: number;
  onClick: () => void;
  title?: string;
}): unknown {
  const intl = useIntl();
  const title =
    props.title ?? intl.formatMessage({ id: "search_filter.edit_filter" });
  const count = props.count ?? 0;

  return (
    <Button
      variant="secondary"
      className="filter-button sdl-filter-button"
      onClick={props.onClick}
      title={title}
    >
      <Icon icon={faFilter} />
      {count ? (
        <Badge pill variant="info">
          {count}
        </Badge>
      ) : undefined}
    </Button>
  );
}
