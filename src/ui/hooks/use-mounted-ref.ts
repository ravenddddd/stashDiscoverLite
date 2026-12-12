/**
 * A ref that is true while the component is mounted.
 *
 * For an async answer that may land after the component is gone: the dialog
 * closed, the page moved on. Read `mounted.current` in the callback and return
 * early when it is false.
 *
 * This covers unmount only. An effect whose dependencies change has a run
 * lifetime as well — a replaced run must not write either — so those keep a
 * local `let live` and flip it in their own cleanup. Use it from a normal
 * effect: the flip happens in a passive cleanup, so a layout effect's cleanup
 * would still read true.
 */
import { React } from "@/ui/react";

export function useMountedRef() {
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
