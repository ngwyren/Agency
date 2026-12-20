/* The walking grid: which floor cells are free, surface heights, paths (A*). */
import { clamp } from '../lib/util.js';
import { T } from './core.js';

function buildNav(root, bounds, floorY) {
  let cell = 0.2;
  const x0 = bounds.min.x,
    z0 = bounds.min.z,
    W = bounds.max.x - x0,
    D = bounds.max.z - z0;
  if ((W / cell) * (D / cell) > 400000) cell = Math.sqrt((W * D) / 400000);
  const nx = Math.max(2, Math.ceil(W / cell)),
    nz = Math.max(2, Math.ceil(D / cell));
  const raw = new Uint8Array(nx * nz),
    y0 = floorY + 0.18,
    y1 = floorY + 1.6;
  // and the highest surface in each cell up to head height, for things that fall (confetti lands on a desk, not through it)
  const top = new Float32Array(nx * nz).fill(floorY),
    yLow = floorY + 0.02,
    yHigh = floorY + 2.4;
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  const mark = (x, z, y) => {
    const i = Math.floor((x - x0) / cell),
      j = Math.floor((z - z0) / cell);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return;
    const k = j * nx + i;
    if (y >= y0 && y <= y1) raw[k] = 1;
    if (y > top[k]) top[k] = y;
  };
  const tri = () => {
    if (Math.max(a.y, b.y, c.y) < yLow || Math.min(a.y, b.y, c.y) > yHigh) return;
    const L = Math.max(a.distanceTo(b), a.distanceTo(c), b.distanceTo(c)),
      n = Math.min(400, Math.max(1, Math.ceil(L / (cell * 0.45))));
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n - i; j++) {
        const u = i / n,
          v = j / n,
          y = a.y + (b.y - a.y) * u + (c.y - a.y) * v;
        if (y >= yLow && y <= yHigh) mark(a.x + (b.x - a.x) * u + (c.x - a.x) * v, a.z + (b.z - a.z) * u + (c.z - a.z) * v, y);
      }
  };
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh || o.userData.noNav || !o.geometry || !o.geometry.attributes.position) return;
    for (let p = o; p; p = p.parent) if (p.visible === false) return;
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    if (ms.every(m => m && m.transparent && m.opacity < 0.05)) return;
    const pos = o.geometry.attributes.position,
      idx = o.geometry.index,
      cnt = idx ? idx.count : pos.count;
    const mats = o.isInstancedMesh
      ? Array.from({ length: o.count }, (_, k) => {
          const mm = new T.Matrix4();
          o.getMatrixAt(k, mm);
          return mm.premultiply(o.matrixWorld);
        })
      : [o.matrixWorld];
    for (const mw of mats)
      for (let t = 0; t + 2 < cnt; t += 3) {
        a.fromBufferAttribute(pos, idx ? idx.getX(t) : t).applyMatrix4(mw);
        b.fromBufferAttribute(pos, idx ? idx.getX(t + 1) : t + 1).applyMatrix4(mw);
        c.fromBufferAttribute(pos, idx ? idx.getX(t + 2) : t + 2).applyMatrix4(mw);
        tri();
      }
  });
  const grid = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      if (i < 2 || j < 2 || i >= nx - 2 || j >= nz - 2) {
        grid[j * nx + i] = 1;
        continue;
      }
      if (!raw[j * nx + i]) continue;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) grid[(j + dj) * nx + (i + di)] = 1;
    }
  const free = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && !grid[j * nx + i];
  // Roomy cells: free ones with free cells all round, room for a body's whole width (arms and all). A walk keeps to them
  // where it can and is only straightened across them; a free cell that is not roomy is a brush: an arm touches what it
  // passes.
  const room = new Uint8Array(nx * nz);
  for (let j = 1; j < nz - 1; j++)
    for (let i = 1; i < nx - 1; i++) {
      let all = 1;
      for (let dj = -1; dj <= 1 && all; dj++) for (let di = -1; di <= 1; di++) if (grid[(j + dj) * nx + (i + di)]) all = 0;
      room[j * nx + i] = all;
    }
  const cellOf = p => [clamp(Math.floor((p.x - x0) / cell), 0, nx - 1), clamp(Math.floor((p.z - z0) / cell), 0, nz - 1)];
  const centre = (i, j) => ({ x: x0 + (i + 0.5) * cell, z: z0 + (j + 0.5) * cell });
  // Open cells: not inside furniture. The free cells above keep a cell of room around everything; the open ones next to
  // furniture are a squeeze (behind a row of meeting chairs, say), taken at a cost when there is no roomier way. Only cells
  // joined to the main floor count: the gap between a chair and its desk is no place to walk to.
  const comp = new Int32Array(nx * nz).fill(-1),
    inner = (i, j) => i >= 2 && j >= 2 && i < nx - 2 && j < nz - 2;
  let mainComp = -1;
  for (let k0 = 0, best = 0, q = []; k0 < nx * nz; k0++) {
    if (comp[k0] >= 0 || raw[k0] || !inner(k0 % nx, (k0 / nx) | 0)) continue;
    comp[k0] = k0;
    q.length = 0;
    q.push(k0);
    for (let h = 0; h < q.length; h++) {
      const k = q[h],
        i = k % nx,
        j = (k / nx) | 0;
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const ii = i + di,
          jj = j + dj,
          kk = jj * nx + ii;
        if (inner(ii, jj) && !raw[kk] && comp[kk] < 0) {
          comp[kk] = k0;
          q.push(kk);
        }
      }
    }
    if (q.length > best) {
      best = q.length;
      mainComp = k0;
    }
  }
  const open = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && comp[j * nx + i] === mainComp;
  // the open cell to step to from a chair (or into one from): the nearest one a straight line reaches by leaving the
  // furniture once, so never one behind a glass wall or across a desk
  function cleanExit(p, q) {
    const L = Math.hypot(q.x - p.x, q.z - p.z),
      n = Math.max(1, Math.ceil(L / (cell * 0.25)));
    let out = false;
    for (let k = 0; k <= n; k++) {
      const [i, j] = cellOf({ x: p.x + ((q.x - p.x) * k) / n, z: p.z + ((q.z - p.z) * k) / n });
      if (!raw[j * nx + i]) out = true;
      else if (out) return false;
    }
    return true;
  }
  function exitCell(p) {
    const [i0, j0] = cellOf(p);
    if (open(i0, j0)) return [i0, j0];
    let near = null;
    for (let r = 1; r < 24; r++) {
      const ring = [];
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++)
          if (Math.max(Math.abs(di), Math.abs(dj)) === r && open(i0 + di, j0 + dj))
            ring.push([di * di + dj * dj, i0 + di, j0 + dj]);
      ring.sort((u, v) => u[0] - v[0]);
      for (const [, i, j] of ring) {
        if (!near) near = [i, j];
        if (cleanExit(p, centre(i, j))) return [i, j];
      }
    }
    return near;
  }
  function nearestFree(i, j) {
    if (free(i, j)) return [i, j];
    for (let r = 1; r < 24; r++) {
      let best = null,
        bd = 1e9;
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r || !free(i + di, j + dj)) continue;
          const d = di * di + dj * dj;
          if (d < bd) {
            bd = d;
            best = [i + di, j + dj];
          }
        }
      if (best) return best;
    }
    return null;
  }
  function astar(s, g, diag) {
    const N = nx * nz,
      gs = new Float32Array(N).fill(Infinity),
      from = new Int32Array(N).fill(-1),
      shut = new Uint8Array(N);
    const heap = [],
      push = (k, f) => {
        heap.push([f, k]);
        let i = heap.length - 1;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (heap[p][0] <= heap[i][0]) break;
          [heap[p], heap[i]] = [heap[i], heap[p]];
          i = p;
        }
      };
    const pop = () => {
      const top = heap[0],
        last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1,
            r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    const hgt = (i, j) => {
      const dx = Math.abs(i - g[0]),
        dz = Math.abs(j - g[1]);
      return diag ? Math.max(dx, dz) + 0.414 * Math.min(dx, dz) : dx + dz;
    };
    const sk = s[1] * nx + s[0],
      gk = g[1] * nx + g[0];
    gs[sk] = 0;
    push(sk, hgt(s[0], s[1]));
    const dirs = diag
      ? [
          [1, 0, 1],
          [-1, 0, 1],
          [0, 1, 1],
          [0, -1, 1],
          [1, 1, 1.414],
          [1, -1, 1.414],
          [-1, 1, 1.414],
          [-1, -1, 1.414],
        ]
      : [
          [1, 0, 1],
          [-1, 0, 1],
          [0, 1, 1],
          [0, -1, 1],
        ];
    let n = 0;
    while (heap.length && n++ < N) {
      const [, k] = pop();
      if (shut[k]) continue;
      shut[k] = 1;
      if (k === gk) break;
      const i = k % nx,
        j = (k / nx) | 0;
      for (const [di, dj, w] of dirs) {
        const ii = i + di,
          jj = j + dj;
        if (!open(ii, jj)) continue;
        if (di && dj && (!open(i + di, j) || !open(i, j + dj))) continue;
        const turn = !diag && from[k] >= 0 && (from[k] % nx === i) !== (di === 0) ? 0.2 : 0;
        const kk = jj * nx + ii,
          ng = gs[k] + w * (room[kk] ? 1 : free(ii, jj) ? 2 : 7) + turn; // a brush costs two steps, a squeeze seven
        if (ng < gs[kk]) {
          gs[kk] = ng;
          from[kk] = k;
          push(kk, ng + hgt(ii, jj));
        }
      }
    }
    if (from[gk] < 0 && gk !== sk) return null;
    const out = [];
    for (let k = gk; k >= 0; k = from[k]) {
      out.push([k % nx, (k / nx) | 0]);
      if (k === sk) break;
    }
    return out.reverse();
  }
  // free floor all the way from p to q (roomy floor, when `wide`)
  function los(p, q, wide) {
    const d = Math.hypot(q.x - p.x, q.z - p.z),
      n = Math.ceil(d / (cell * 0.35));
    for (let k = 1; k < n; k++) {
      const t = k / n,
        [i, j] = cellOf({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t });
      if (wide ? !room[j * nx + i] : !free(i, j)) return false;
    }
    return true;
  }
  // every open cell is joined to every other (one component), so a path exists between any two exit cells
  function path(fromP, toP, ortho) {
    const sc = exitCell(fromP),
      gc = exitCell(toP);
    if (!sc || !gc) return [fromP, toP];
    const cells = astar(sc, gc, !ortho);
    if (!cells) return [fromP, toP];
    let pts = cells.map(([i, j]) => centre(i, j));
    if (ortho) {
      const out = [pts[0]];
      for (let k = 1; k < pts.length - 1; k++) {
        const a1 = pts[k - 1],
          b1 = pts[k],
          c1 = pts[k + 1];
        if (Math.abs((b1.x - a1.x) * (c1.z - b1.z) - (b1.z - a1.z) * (c1.x - b1.x)) > 1e-6) out.push(b1);
      }
      out.push(pts[pts.length - 1]);
      pts = out;
    } else if (pts.length > 2) {
      const out = [pts[0]];
      let i = 0;
      while (i < pts.length - 1) {
        let j = pts.length - 1;
        while (j > i + 1 && !los(pts[i], pts[j], true)) j--;
        out.push(pts[j]);
        i = j;
      }
      // (a stretch through a narrow place is left cell by cell: one point for each straight run of it)
      pts = out.filter((b1, k) => {
        const a1 = out[k - 1],
          c1 = out[k + 1];
        return !a1 || !c1 || Math.abs((b1.x - a1.x) * (c1.z - b1.z) - (b1.z - a1.z) * (c1.x - b1.x)) > 1e-6;
      });
    }
    return [fromP, ...pts, toP];
  }
  const walkable = (x, z) => free(...cellOf({ x, z })); // roomy floor; outside the grid counts as blocked (its border is)
  const isOpen = (x, z) => open(...cellOf({ x, z })); // not inside furniture (a squeeze counts)
  const surface = (x, z) => {
    const [i, j] = cellOf({ x, z });
    return top[j * nx + i];
  };
  return {
    path,
    los,
    free,
    cellOf,
    nearestFree,
    centre,
    walkable,
    isOpen,
    surface,
    cell,
    dump: () => ({
      nx,
      nz,
      x0,
      z0,
      cell,
      grid: Array.from(grid),
      raw: Array.from(raw),
      open: Array.from(comp, k => (k === mainComp ? 1 : 0)),
    }),
  };
}

export { buildNav };
