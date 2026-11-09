// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * Stash's settings layout pieces, shared by the settings view and the
 * statistics cards it draws below the sync panel.
 *
 * A `setting-section` is a heading over a `Card`; a `setting` is one row: a
 * heading (and optional sub-heading) on the left, the control on the right.
 * `action` puts a control at the end of the heading row (the statistics cards
 * use it for their refresh icon).
 */
import { Card } from "@/native/stash";
import { React } from "@/ui/react";

export function SettingSection(props: {
  heading?: string;
  sub?: string;
  action?: unknown;
  children?: unknown;
}): unknown {
  return (
    <div className="setting-section">
      {props.heading ? (
        <div className="sdr-setting-head">
          <h1>{props.heading}</h1>
          {props.action ? <span>{props.action}</span> : null}
        </div>
      ) : null}
      {props.sub ? <div className="sub-heading">{props.sub}</div> : null}
      <Card>{props.children}</Card>
    </div>
  );
}

export function Setting(props: {
  heading?: string;
  sub?: string;
  children?: unknown;
}): unknown {
  return (
    <div className="setting">
      <div>
        {props.heading ? <h3>{props.heading}</h3> : null}
        {props.sub ? <div className="sub-heading">{props.sub}</div> : null}
      </div>
      <div>{props.children}</div>
    </div>
  );
}
