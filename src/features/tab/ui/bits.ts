/**
 * The two elements the fallback panel and the meta row share.
 *
 * Convention: solid buttons are actions, outlined chips are status.
 */

export function makeChip(text: string, kind?: string): HTMLElement {
  const chip = document.createElement("span");
  chip.className = "sdr-chip" + (kind ? ` sdr-chip--${kind}` : "");
  chip.textContent = text;
  return chip;
}

export function makePanelBtn(
  label: string,
  kind?: string,
  size?: string
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  const height =
    size === "sm" ? "sdr-btn-sm" : size === "md" ? "sdr-btn-md" : "sdr-btn-lg";
  button.className = `sdr-btn ${height} sdr-btn-${kind || "secondary"}`;
  button.textContent = label;
  return button;
}
