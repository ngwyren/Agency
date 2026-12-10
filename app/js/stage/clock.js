/* The people's clock (a test simulation can run it ahead of real time). */

let simClock = 0;
function clock() {
  return Math.max(performance.now(), simClock);
}
function runClockTo(t) {
  simClock = t;
}

export { clock, runClockTo };
