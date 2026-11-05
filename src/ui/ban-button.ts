/**
 * The DOM ignore button, kept for the lazy discover bundle.
 *
 * `discover.js` is a separate script that cannot import modules; it reaches
 * this through `window.SDR.banButton`. The scene modal no longer uses it (its
 * action row is React), but the performer panel does, and both places must keep
 * the same look: a solid chip whose icon turns white and whose label asks for
 * confirmation on the first press.
 */
import { t } from "@/lib/i18n";

const BAN_SVG =
  '<svg viewBox="0 0 512 512" fill="currentColor" aria-hidden="true">' +
  '<path d="M367.2 412.5L99.5 144.8C77.1 176.1 64 214.5 64 256c0 106 86 192 192 192c41.5 0 79.9-13.1 111.2-35.5zm45.3-45.3C434.9 335.9 448 297.5 448 256c0-106-86-192-192-192c-41.5 0-79.9 13.1-111.2 35.5L412.5 367.2zM0 256a256 256 0 1 1 512 0A256 256 0 1 1 0 256z"/>' +
  "</svg>";

export interface BanButtonOptions {
  label?: string;
  title?: string;
  aria?: string;
  onConfirm?: () => void;
}

interface ArmedButton extends HTMLButtonElement {
  _armT?: ReturnType<typeof setTimeout>;
}

export function sdrBanButton(options: BanButtonOptions): HTMLButtonElement {
  const label = options.label || t("modal.ignore");
  const btn = document.createElement("button") as ArmedButton;
  btn.type = "button";
  btn.className = "sdr-dp-btn solid sdr-dp-banbtn";
  btn.innerHTML = `<span class="sdr-dp-banico">${BAN_SVG}</span><span>${label}</span>`;
  if (options.title) btn.title = options.title;
  if (options.aria) btn.setAttribute("aria-label", options.aria);

  function disarm(): void {
    clearTimeout(btn._armT);
    btn.removeAttribute("data-armed");
    btn.classList.remove("danger");
    const text = btn.querySelector("span:last-child");
    if (text) text.textContent = label;
  }

  btn.addEventListener("click", () => {
    if (btn.getAttribute("data-armed") !== "1") {
      btn.setAttribute("data-armed", "1");
      btn.classList.add("danger");
      const text = btn.querySelector("span:last-child");
      if (text) text.textContent = t("modal.ignore.confirm");
      clearTimeout(btn._armT);
      btn._armT = setTimeout(() => {
        if (btn.isConnected) disarm();
      }, 4000);
      return;
    }
    disarm();
    options.onConfirm?.();
  });

  return btn;
}
