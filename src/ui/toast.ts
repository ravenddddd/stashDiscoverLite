/**
 * The plugin's one lightweight toast.
 *
 * Ignoring a scene is a one-click action that removes it from view, so there
 * has to be an undo entry point — this is it. One toast at a time: a second
 * call replaces the first, and a toast with an action closes on click.
 */
export interface ToastOptions {
  duration?: number;
  title?: string;
  actionText?: string;
  onAction?: () => void;
  /** Pre-built HTML for a summary line; user text always goes through `text`. */
  html?: string;
}

let toastEl: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function toast(text: string, opts: ToastOptions = {}): () => void {
  try {
    if (toastEl) {
      toastEl.remove();
      toastEl = null;
    }
    clearTimeout(toastTimer);
    const node = document.createElement("div");
    node.className = "sdr-toast";
    const span = document.createElement("span");
    span.className = "sdr-toast-text";
    // A summary line needs innerHTML to carry its colours; everything else is
    // textContent, because user input and source titles may contain markup.
    if (opts.html) span.innerHTML = opts.html;
    else span.textContent = text;
    node.appendChild(span);
    const close = () => {
      clearTimeout(toastTimer);
      if (toastEl === node) toastEl = null;
      if (node.isConnected) node.remove();
    };
    if (opts.title) span.title = opts.title;
    if (opts.actionText && typeof opts.onAction === "function") {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "sdr-toast-act";
      button.textContent = opts.actionText;
      button.onclick = () => {
        close();
        opts.onAction?.();
      };
      node.appendChild(button);
    }
    document.body.appendChild(node);
    toastEl = node;
    requestAnimationFrame(() => {
      if (node.isConnected) node.classList.add("show");
    });
    toastTimer = setTimeout(close, opts.duration || 4000);
    return close;
  } catch {
    return () => {};
  }
}
