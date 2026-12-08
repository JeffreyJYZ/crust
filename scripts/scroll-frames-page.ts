/**
 * The page half of the scroll probe: the page drives its own scroll once per animation frame and
 * records the interval between frames, so the number is the compositor's cadence rather than the
 * reporter's opinion.
 *
 * `window.scrollBy` alone stops moving once the page hits its end while the frame clock keeps
 * ticking, which would report full frame pacing for a page that stopped scrolling. The step reverses
 * direction at each edge instead, so `scrollY` keeps changing for the whole window, and the page
 * counts the frames where it actually did (`movedFrames`).
 *
 * The ready signal is two `setTimeout` hops, not `requestAnimationFrame`: WebKit suspends the frame
 * clock for a view it considers occluded, so a rAF-based signal never arrives and a probe waiting on
 * it reports a load failure for a page that loaded.
 *
 * Completion is signalled with a `fetch`, not by the host evaluating a script. Two measurements on
 * this machine made that a requirement: polling `window.__scrollState` every 100 ms while the page
 * ran produced 16 stalls in 60 s, and the same run with no polling produced none. The probe must not
 * be the work it measures, so the host waits on a plain boolean that the page sets through a request.
 */

export const INSTRUMENT = `<script>
(() => {
  setTimeout(() => setTimeout(() => fetch("/ready").catch(() => {}), 0), 0);
  window.__scrollResult = "";
  window.__scroll = function (ms, scroll) {
    const deltas = [];
    const tops = [];
    let moved = 0;
    let top = window.scrollY;
    let dir = 1;
    const start = performance.now();
    let last = start;
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const step = (t) => {
      deltas.push(t - last);
      last = t;
      if (scroll !== false) {
        let next = top + 8 * dir;
        if (next >= max) dir = -1;
        else if (next <= 0) dir = 1;
        next = Math.min(max, Math.max(0, next));
        window.scrollTo(0, next);
        if (window.scrollY !== top) moved += 1;
        top = window.scrollY;
      }
      tops.push(top);
      if (t - start < ms) requestAnimationFrame(step);
      else {
        window.__scrollResult = JSON.stringify({
          deltas,
          movedFrames: moved,
          range: Math.round(Math.max(...tops) - Math.min(...tops)),
          first: Math.round(tops[0] ?? 0),
          last: Math.round(tops[tops.length - 1] ?? 0),
          height: document.documentElement.scrollHeight,
          viewport: window.innerHeight,
          visibility: document.visibilityState,
        });
        fetch("/done").catch(() => {});
      }
    };
    requestAnimationFrame(step);
  };
})();
</script>`;

/** The page with the instrumentation inserted, so a page without a body tag still measures. */
export function instrumented(page: string): string {
	return page.includes("</body>") ? page.replace("</body>", `${INSTRUMENT}</body>`) : page + INSTRUMENT;
}
