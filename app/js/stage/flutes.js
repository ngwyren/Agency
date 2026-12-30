/* The fluted glass walls on Low. A rib is four faces wide, and at most distances each of them is thinner than a pixel of
   Low's small picture: every one a pixel touches is shaded for it, as edges are smoothed by samples there (see pipeline.js),
   and the glass came to a third of the frame. Two thinner meshes stand behind the ribs in the same lists, so changing
   over is one number (drawRange), as with the crew's suits (crew-look.js):
   - one face a rib. What a rib shows comes from the light along its curve and its place across it (uv.x), both spread over
     the one face as over the four: only the 12 mm it stands out are gone, a pixel or two.
   - one pane a wall, once ribs are finer than two pixels and the material has faded them into their average (studioPane). */
import { T } from './core.js';
import { cast } from './studio-art.js';

const RIB = 24, // corners of one side of a rib: four quads, each two triangles, across it from uv.x 0 to 1
  DEEP = 0.64, // how far out a flat face stands, between the foot of a rib and its front: a rib's middle depth
  SMALL = 0.2, // the size of a pixel, in ribs, from which a rib is one face,
  FADED = 0.42 / cast.flatRib; // and from which nothing of it is left (studioPane)
const walls = new Set();

function thinFlutes(root) {
  root.traverse(o => {
    if (o.isMesh && o.material && o.material.name === 'fluted_glass') thin(o.geometry);
  });
}
function thin(g) {
  const { position: p, normal: n, uv } = g.attributes,
    count = p.count;
  if (g.index || g.userData.ranges || !n || !uv || count % RIB) return;
  const ribs = [], // each side of a rib: its corners low and high at either end, and one on its front
    runs = [], // the same for a stretch of ribs side by side
    open = new Map(),
    apart = (i, j) => Math.hypot(p.getX(i) - p.getX(j), p.getY(i) - p.getY(j), p.getZ(i) - p.getZ(j)) > 0.002;
  for (let at = 0; at < count; at += RIB) {
    const foot = [],
      head = [];
    let front = -1;
    for (let i = at; i < at + RIB; i++) {
      const u = uv.getX(i),
        end = u < 0.01 ? 0 : u > 0.99 ? 1 : -1;
      if (end >= 0) (uv.getY(i) < 0.5 ? foot : head)[end] = i;
      else if (Math.abs(u - 0.5) < 0.01) front = i;
    }
    if (front < 0 || [0, 1].some(k => foot[k] === undefined || head[k] === undefined)) return; // ribs of another make: as they are
    ribs.push({ foot, head, front });
    const side = [n.getX(front), n.getZ(front)].map(Math.round).join(),
      last = open.get(side);
    if (last && !apart(last.foot[1], foot[0]) && !apart(last.head[1], head[0])) {
      last.foot[1] = foot[1];
      last.head[1] = head[1];
    } else {
      const run = { foot: [...foot], head: [...head], front };
      runs.push(run);
      open.set(side, run);
    }
  }
  const corners = []; // [the corner whose place it takes, the one whose light and uv it takes, one on the front]
  const face = ({ foot, head, front }, own) => {
    const [a, b, c, d] = [foot[0], foot[1], head[1], head[0]],
      turn = (p.getX(b) - p.getX(a)) * n.getZ(front) - (p.getZ(b) - p.getZ(a)) * n.getX(front); // > 0: a b c faces outwards
    for (const i of turn > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]) corners.push([i, own ? i : front, front]);
  };
  ribs.forEach(r => face(r, true));
  const one = corners.length;
  runs.forEach(r => face(r, false));
  for (const [name, a] of Object.entries(g.attributes)) {
    const size = a.itemSize,
      all = new a.array.constructor((count + corners.length) * size);
    all.set(a.array);
    corners.forEach(([place, look, front], k) => {
      const to = (count + k) * size;
      for (let c = 0; c < size; c++) all[to + c] = a.array[(name === 'position' ? place : look) * size + c];
      if (name !== 'position') return;
      const out = (p.getX(front) - p.getX(place)) * n.getX(front) + (p.getZ(front) - p.getZ(place)) * n.getZ(front);
      all[to] += n.getX(front) * out * DEEP;
      all[to + 2] += n.getZ(front) * out * DEEP;
    });
    if (name === 'uv') for (let k = 0; k < one; k++) all[(count + k) * size + 1] = 2; // the mark of a rib of one face
    g.setAttribute(name, new T.BufferAttribute(all, size, a.normalized));
  }
  g.userData.ranges = [
    [0, count],
    [count, one],
    [count + one, corners.length - one],
  ];
  g.setDrawRange(0, count);
  walls.add(g);
  g.addEventListener('dispose', () => walls.delete(g));
}

/* Each frame: how many metres one pixel of the picture covers (0: draw every face), and the camera. The walls stand along x or z, and a pixel
   covers the more of them the further they are turned from the view: the one turned least decides. */
function flutesDetail(perPixel, camera) {
  const e = camera.matrixWorld.elements,
    pixel = perPixel / Math.max(Math.abs(e[0]), Math.abs(e[2])) / cast.rib,
    which = pixel > FADED ? 2 : pixel > SMALL ? 1 : 0;
  for (const g of walls) {
    const [start, count] = g.userData.ranges[which];
    if (g.drawRange.start !== start) g.setDrawRange(start, count);
  }
}

export { flutesDetail, thinFlutes };
