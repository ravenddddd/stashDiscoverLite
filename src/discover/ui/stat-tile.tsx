// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The small pieces the settings statistics share: a stat tile and the two
 * number formats both cards use.
 */
import { React } from "@/ui/react";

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

export function Stat(props: { label: string; value: string }): unknown {
  return (
    <div className="sdr-stat">
      <b>{props.value}</b>
      <span>{props.label}</span>
    </div>
  );
}
