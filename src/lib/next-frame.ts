/**
 * Resolves once the browser has had a chance to paint the pending render.
 *
 * A list whose page was just changed has its data immediately, but its cards
 * arrive on the next frame (React schedules the render). Two animation frames
 * cover a render that lands in either one; a timer covers hosts without
 * `requestAnimationFrame`, and the timeout covers a hidden tab, where frames
 * do not fire at all.
 */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      resolve();
    };
    if (typeof requestAnimationFrame !== "function") {
      setTimeout(finish, 0);
      return;
    }
    requestAnimationFrame(() => requestAnimationFrame(finish));
    setTimeout(finish, 250);
  });
}
