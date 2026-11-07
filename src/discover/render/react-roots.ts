/**
 * React roots for the Discover page's scene grids.
 *
 * The page is still a vanilla renderer: every repaint replaces the content
 * subtree. Each scene grid therefore gets its own React root, and the page
 * has to unmount those roots before throwing their nodes away.
 *
 * The first commit is wrapped in `flushSync` when Stash exposes it, because
 * the views measure the grid synchronously right after appending it (row
 * trimming, layout checks); a concurrent render would leave the grid empty for
 * that pass.
 */
import { getReactDOM, getReactDOMClient } from "@/ui/react";

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

const roots = new Map<Element, Root>();

/** True when a root could be created; false in a test without ReactDOM. */
export function mountReact(container: Element, node: unknown): boolean {
  const client = getReactDOMClient();
  if (!client) return false;
  let root = roots.get(container);
  if (!root) {
    root = client.createRoot(container);
    roots.set(container, root);
  }
  const flush = getReactDOM()?.flushSync;
  if (flush) flush(() => root?.render(node));
  else root.render(node);
  return true;
}

/** Unmounts every root whose container sits inside `element`. */
export function disposeReactWithin(element: Element): void {
  for (const [container, root] of [...roots]) {
    if (container === element || element.contains(container)) {
      root.unmount();
      roots.delete(container);
    }
  }
}

/** Unmounts every root the page still tracks. */
export function disposeAllReact(): void {
  for (const [container, root] of [...roots]) {
    root.unmount();
    roots.delete(container);
  }
}
