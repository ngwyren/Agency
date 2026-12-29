/* Metres in the office XZ plane. Tile seams, recessed lines and motion use
   the same coordinates. A lane ends at a junction or stop. Its intervening
   corners are circular quarter turns around the same fillet as the tiles. */
const spans = [];
const radius = 0.083;
function lane(...p) {
  const line = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const [x, z] = p[i];
    const towards = ([a, b]) => {
      const k = radius / Math.hypot(a - x, b - z);
      return [(a - x) * k, (b - z) * k];
    };
    const [ax, az] = towards(p[i - 1]),
      [bx, bz] = towards(p[i + 1]);
    for (let k = 0; k <= 6; k++) {
      const t = (k * Math.PI) / 12,
        u = 1 - Math.cos(t),
        v = 1 - Math.sin(t);
      line.push([x + ax * v + bx * u, z + az * v + bz * u]);
    }
  }
  line.push(p.at(-1));
  const path = line.map(([x, z]) => ({ x, z, guide: true }));
  spans.push(path);
  return path;
}
function chain(...points) {
  const path = [];
  for (let i = 1; i < points.length; i++) path.push(...lane(points[i - 1], points[i]).slice(i === 1 ? 0 : 1));
  return path;
}

// One square lattice for the whole shell. All aisle coordinates are grid
// indices. Short spurs stop under the boots at each workstation.
const tiles = { pitch: 0.9, offset: 0.45, columns: 24, rows: 17, radius };
const columnAt = i => Math.round(100 * i * tiles.pitch) / 100;
const rowAt = j => Math.round(100 * (j * tiles.pitch + tiles.offset)) / 100;
const at = (i, j) => [columnAt(i), rowAt(j)];
const west = -4,
  east = 5,
  door = 2,
  north = -2,
  south = 3,
  lobby = 5,
  back = -9,
  hall = -5;
const nodes = [
  [0, lobby],
  [west, south],
  [0, south],
  [east, north],
  [door, north],
  [west, north],
  [-7, north],
  [-9, lobby],
].map(([i, j]) => at(i, j));
// Give each light the actual vertices used by navigation, including every
// fillet. Only straight runs may be split into separate walkable spans.
const bottom = chain(at(west, south), at(-2, south), at(0, south), at(door, south));
const right = lane(at(door, south), at(east, south), at(east, north));
const top = chain(at(east, north), at(door, north), at(0, north), at(-2, north), at(west, north));
const left = lane(at(west, north), at(west, south));
for (const row of [north, south])
  for (const col of [-2, 0, door]) lane(at(col, row), [columnAt(col), row === north ? -0.3375 : 2.1375]);

// Both sides of reception and the lounge corner.
const entry = lane(at(0, south), at(0, lobby));
lane(at(0, lobby), [0, 5.4]);
const reception = lane(at(0, lobby), at(door, lobby), at(door, 8), at(0, 8), [0, 7.0875]);
const side = lane(at(west, south), at(west, lobby), at(-9, lobby));
const lounge = lane(at(-9, lobby), at(-9, 6), at(-11, 6));
// Private office and the unobstructed gap around the board.
chain(at(west, north), at(-7, north), at(-9, north), at(-9, lobby));
lane(at(-7, north), at(-7, back), at(-11, back), at(-11, -8));
lane(at(-11, -8), at(-11, -7), [-9.45, rowAt(-7)]);
// Meeting room.
const foyer = lane(at(door, north), at(door, hall));
const conference = lane(at(door, hall), at(door, back), at(0, back));
lane(at(door, hall), at(0, hall));
const seats = chain(at(0, back), at(-1, back), at(-2, back));
chain(at(0, hall), at(-1, hall), at(-2, hall));
for (const row of [hall, back]) {
  for (const col of [0, -1, -2]) lane(at(col, row), [columnAt(col), row === hall ? -4.6125 : -7.0875]);
}
lane(at(-2, hall), at(-4, hall), at(-4, -7), [-2.925, rowAt(-7)]);

// A visitor stops on the aisle behind the host, clear of their desk.
function visitStop(host, desk) {
  if (host === 'Michael') return { x: columnAt(-11), z: rowAt(-8) };
  if (host === 'You') return { x: 0, z: 5.4 };
  return { x: desk.x, z: rowAt(desk.z > 1 ? south : north) };
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Two orange strips share a closed loop. The three blue branches are
// staggered along that same clock so that they don't enter in unison.
const join = (start, ...rest) => start.concat(...rest.map(line => line.slice(1)));
const loop = join(bottom, right, top, left);
const spacing = loop.reduce((s, p, i) => (i ? s + distance(loop[i - 1], p) : 0), 0) / 2;
const tracks = [
  { points: loop, orange: true, offset: 0 },
  { points: join(entry, reception), offset: 0.02 },
  { points: join(side, lounge), offset: 0.37 },
  { points: join(foyer, conference, seats).reverse(), offset: 0.67 },
];

function studioNav(nav) {
  const graph = new Map(),
    segments = [];
  const key = p => Math.round(p.x * 10000) + ',' + Math.round(p.z * 10000);
  function vertex(p) {
    const k = key(p);
    if (!graph.has(k)) graph.set(k, { point: p, edges: [] });
    return graph.get(k);
  }
  for (const line of spans) {
    // Honour the actual furniture grid, even when a local office is edited.
    if (line.some((p, i) => !nav.isOpen(p.x, p.z) || (i && !nav.los(line[i - 1], p)))) continue;
    for (let i = 1; i < line.length; i++) {
      const a = vertex(line[i - 1]),
        b = vertex(line[i]),
        len = distance(a.point, b.point);
      a.edges.push([b, len]);
      b.edges.push([a, len]);
      segments.push([a, b, len]);
    }
  }
  // An interrupted errand can start at any point along a long straight or a
  // turn. Split that segment in place for this request, in either direction.
  function entry(p) {
    const here = graph.get(key(p));
    if (here) return { point: p, edges: [[here, 0]] };
    let hit = null,
      best = 0.65;
    for (const [a, b, len] of segments) {
      const { x, z } = a.point,
        dx = b.point.x - x,
        dz = b.point.z - z;
      const t = Math.max(0, Math.min(1, ((p.x - x) * dx + (p.z - z) * dz) / (len * len)));
      const point = { x: x + t * dx, z: z + t * dz, guide: true };
      const delta = distance(p, point);
      if (delta >= best || (delta > 0.001 && !nav.los(p, point))) continue;
      best = delta;
      hit = {
        point,
        edges: [
          [a, t * len],
          [b, (1 - t) * len],
        ],
      };
    }
    return hit;
  }
  function path(a, b, ortho) {
    const end = graph.get(key(b)),
      start = !ortho && end && entry(a);
    // User-edited locations outside the built-in set still use grid navigation.
    if (!start) return nav.path(a, b, ortho);
    const prev = new Map(),
      cost = new Map(start.edges),
      open = new Set(cost.keys());
    while (open.size) {
      let k = null;
      for (const n of open) if (!k || cost.get(n) < cost.get(k)) k = n;
      if (k === end) break;
      open.delete(k);
      for (const [to, len] of k.edges) {
        const total = cost.get(k) + len;
        if (total >= (cost.get(to) ?? Infinity)) continue;
        prev.set(to, k);
        cost.set(to, total);
        open.add(to);
      }
    }
    if (!cost.has(end)) return nav.path(a, b, false);
    const steps = [b];
    for (let at = prev.get(end); at; at = prev.get(at)) steps.push(at.point);
    // The first vertex is already the origin when departing a stop.
    // Do not introduce a zero-length segment into the walk or its timing.
    if (steps.length > 1 && distance(start.point, steps.at(-1)) < 0.0001) steps.pop();
    if (distance(a, start.point) > 0.001) steps.push(start.point);
    return [a, ...steps.reverse()];
  }
  return { ...nav, path, visitStop };
}
// Empty destinations end in a recessed contact, not a cut-off line.
function wireEnds() {
  const ends = new Map();
  for (const line of spans)
    for (const point of [line[0], line.at(-1)]) {
      const key = point.x + ',' + point.z;
      ends.set(key, ends.has(key) ? null : point);
    }
  return [...ends.values()].filter(Boolean);
}

export { spans, studioNav, tiles, nodes, tracks, spacing, wireEnds };
