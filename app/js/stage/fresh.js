/* A picture that changes on a thing that stands still: a computer's screen, the TV in the meeting room.
   On Medium and High the frames add up while nothing moves (TRAA and TAAU, see pipeline.js), so an old picture went on
   showing through the new one for about half a second, and a page being scrolled never came clear. Such a picture therefore
   has two canvases: the one on show, and the one the next picture is painted on. Where the two differ the scene pass marks
   the pixel as fresh: it takes the new frame whole, half of the next one, a third of the one after that. What did not
   change keeps its frames, and stays as sharp as it was: a blinking cursor redraws the cursor, not the page around it. */
import { T } from './core.js';
import { ctex } from './materials.js';

const FRAMES = 16; // after that many the picture is settled, and frames count as everywhere else
const young = new Map(); // materials whose picture has just changed: how many frames it has been on show

// the canvas the next picture goes on
function otherSide(t) {
  if (!t.other) {
    t.other = ctex(t.c.width, t.c.height, () => {});
    t.other.other = t;
  }
  return t.other;
}
function dropSides(t) {
  t.tex.dispose();
  if (t.other) t.other.tex.dispose();
}

// how much of a frame a pixel must take at least; `now` and `was` are the two pictures there
function freshness(now, was) {
  const F = T.TSL,
    apart = now.rgb.sub(was.rgb).abs();
  return F.max(apart.r, apart.g, apart.b).smoothstep(0.003, 0.012).mul(F.materialReference('fresh', 'float'));
}

// a new picture is on show on this material
function turned(mat) {
  young.set(mat, 1);
  mat.fresh = 1;
}
// after each frame drawn
function freshFrame() {
  for (const [mat, n] of young) {
    if (n < FRAMES) young.set(mat, n + 1);
    else young.delete(mat);
    mat.fresh = n < FRAMES ? 1 / (n + 1) : 0;
  }
}
export { dropSides, freshFrame, freshness, otherSide, turned };
