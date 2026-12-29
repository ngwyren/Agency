/* Small pure helpers: numbers, easing, waiting, strings and dates. No DOM, no app state. */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep = (ms, signal) =>
  new Promise(res => {
    if (REDUCE) ms = Math.min(ms, 40);
    if (signal && signal.aborted) {
      res();
      return;
    }
    let timer = 0;
    const done = () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', done);
      res();
    };
    timer = setTimeout(done, ms);
    if (signal) signal.addEventListener('abort', done, { once: true });
  });
const untilAbort = (promise, signal) =>
  signal.aborted
    ? Promise.resolve()
    : Promise.race([promise, new Promise(res => signal.addEventListener('abort', res, { once: true }))]);
const str = (v, n) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim().slice(0, n);
const SAY_MAX = 400; // a line someone says is kept whole up to here (they are asked for 22 words)
// how long a line stays up: long enough to read it
const readMs = text => clamp(1300 + text.length * 45, 2000, 12000);
const dayStart = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const p2 = n => String(n).padStart(2, '0');
const dayMonth = d => `${p2(d.getDate())}/${p2(d.getMonth() + 1)}`;
const when = ts => {
  const d = new Date(ts);
  return isNaN(d) ? '' : `${p2(d.getHours())}:${p2(d.getMinutes())}, ${dayMonth(d)}`;
};

export { REDUCE, SAY_MAX, clamp, dayMonth, dayStart, ease, lerp, readMs, sleep, str, untilAbort, when };
