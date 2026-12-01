// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The pieces the two statistics cards share, shaped the way Stash's settings
 * render them: a label/value grid inside a `setting` row, a small button
 * group, a bare bar strip, and a minimal icon button in the section head.
 */
import {
  Button,
  ButtonGroup,
  faArrowUpRightFromSquare,
  faRotate,
  Icon,
} from "@/native/stash";
import { React } from "@/ui/react";
import { Tip } from "@/ui/tip";

export function countText(value: number): string {
  return new Intl.NumberFormat().format(value);
}

export function sizeText(value: number): string {
  if (value >= 1024 * 1024 * 1024) {
    return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`;
  }
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${value} B`;
}

export function durationText(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (value >= 1000) return `${(value / 1000).toFixed(1)} s`;
  return `${Math.round(value)} ms`;
}

export function dateText(value: number | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

/** The four-column label/value grid inside a settings row. */
export function Metrics(props: { children?: unknown }): unknown {
  return <span className="sdl-metrics">{props.children}</span>;
}

export function Metric(props: {
  label: string;
  value: string;
  title?: string;
  /** A documentation page, shown as a link icon beside the label. */
  link?: { href: string; title: string };
}): unknown {
  return (
    <span className="sdl-metric" title={props.title}>
      <span className="sdl-metric-label">
        {props.label}
        {props.link ? (
          <a
            className="sdl-metric-link"
            href={props.link.href}
            target="_blank"
            rel="noopener noreferrer"
            title={props.link.title}
            aria-label={props.link.title}
          >
            <Icon icon={faArrowUpRightFromSquare} />
          </a>
        ) : null}
      </span>
      <span className="sdl-metric-value">{props.value}</span>
    </span>
  );
}

/** A joined button group, the way a two-state setting is shown natively. */
export function Segmented(props: {
  value: string;
  options: ReadonlyArray<{ id: string; label: string }>;
  onChange(value: string): void;
}): unknown {
  return (
    <ButtonGroup size="sm" className="sdl-segmented">
      {props.options.map((option) => (
        <Button
          key={option.id}
          variant={option.id === props.value ? "primary" : "secondary"}
          onClick={() => props.onChange(option.id)}
        >
          {option.label}
        </Button>
      ))}
    </ButtonGroup>
  );
}

/** The bare bar strip: counts normalised to the tallest bar. */
export function Bars(props: {
  counts: readonly number[];
  /** One tooltip line per bar; the caller builds it from the bucket's start. */
  labels?: readonly string[];
  from: string;
  to: string;
}): unknown {
  const peak = Math.max(1, ...props.counts);
  return (
    <>
      <span className="sdl-bars">
        {props.counts.map((value, index) => {
          const bar = (
            <span
              key={index}
              className="sdl-bar"
              style={{
                height: `${Math.max(2, Math.round((value / peak) * 100))}%`,
              }}
            />
          );
          const label = props.labels?.[index];
          return label ? (
            <Tip key={index} label={label}>
              {bar}
            </Tip>
          ) : (
            bar
          );
        })}
      </span>
      <span className="sdl-bars-labels">
        <span>{props.from}</span>
        <span>{props.to}</span>
      </span>
    </>
  );
}

/** The section head's refresh control: a normal secondary button. */
export function StatsRefresh(props: {
  label: string;
  onClick(): void;
  disabled?: boolean;
}): unknown {
  return (
    <Button
      variant="secondary"
      size="sm"
      className="sdl-stats-refresh"
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon
        icon={faRotate}
        className={props.disabled ? "spinning" : undefined}
      />
      <span>{props.label}</span>
    </Button>
  );
}
