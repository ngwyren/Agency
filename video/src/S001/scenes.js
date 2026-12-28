/* S001 "Count the R's in this number": the whole film as one function of time, after Franklin's storyboard.
   White = letters, cobalt = numbers, orange = the letter r and whatever is being looked at.
   Every block is two halves back to back: cobalt with a number in front, white with a word behind. */
import * as T from "three";
import { back, clamp, hash, lerp, out, prog, smooth } from "../film/kit";

const PI = Math.PI, RAD = PI / 180;
const line = (k) => k, fall = (k) => k * k;
const E = { smooth, out, back: (k) => back(k, 1.5), line, fall };
// a value over time: [[time, value], [time, value, easing into it], ...]
const tr = (t, keys) => {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++)
    if (t < keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], E[keys[i][2] || "smooth"](prog(t, keys[i - 1][0], keys[i][0])));
  return keys[keys.length - 1][1];
};
const bump = (t, at, d) => (t < at || t > at + d ? 0 : Math.sin((PI * (t - at)) / d)); // up and back once
const shake = (t, at, size) => (t < at ? 0 : size * Math.exp(-(t - at) * 14) * Math.sin((t - at) * 70));

const U = 0.46, V = 0.4; // where the camera's target sits in the picture
const CY = 2.6; // eye level of the straight-on shots
const across = 0.2597, down = 0.4617; // the picture's width and height, one unit away
const yAt = (v, dist) => CY - (v - V) * down * dist;

const PIECES = [
  { w: "How", n: "5299", row: 0, wide: 1.9 },
  { w: "many", n: "1991", row: 0, wide: 2.2 },
  { w: "R", n: "460", row: 1, wide: 1.25 },
  { w: "'s", n: "885", row: 1, wide: 1.25 },
  { w: "are", n: "553", row: 1, wide: 1.54 },
  { w: "in", n: "306", row: 1, wide: 1.25 },
  { w: "strawberry", n: "101830", row: 2, wide: 4 },
  { w: "?", n: "30", row: 2, wide: 0.95 },
];
const HERO = 6, FLIP = [11.02, 11.16, 11.3, 11.44, 11.58, 11.72, 12.02, 11.86];
const ROWS = ["How many", "R's are in", "strawberry?"], ROW_H = [1.3, 1.3, 1.6];
const PANEL_Y = [1.45, 0.15, -1.3], SPREAD_Y = [1.61, 0.15, -1.46];
const REDS = [2, 7, 8]; // the r's of strawberry
const CUTS = [9.74, 9.81, 9.88, 9.95, 10.02, 10.09, 10.16];

export const build = (k) => {
  const S = k.scene, add = (o) => (S.add(o), o);
  const mesh = (g, m, shadow = true) => { const o = new T.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = shadow; return add(o); };
  const floor = mesh(new T.PlaneGeometry(260, 260), k.mats.floor); floor.rotation.x = -PI / 2; floor.castShadow = false;
  Object.values(k.mats).forEach((m) => (m.fog = m === k.mats.floor));
  const orange = new T.Color("#ff6a10");

  // ---- type that can be handled letter by letter
  const tune = (l, { s = 1, z = 0, show = true, heat = 0, y = 0 } = {}) => {
    const b = l.geometry.boundingBox, cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2;
    l.scale.set(s, s, 1 + z * 6); l.position.set(l.userData.x0 + cx * (1 - s), cy * (1 - s) + y, z * 0.4); l.visible = show && s > 0.01;
    if (l.userData.heat !== heat) { l.userData.heat = heat; l.material.color.copy(l.userData.base).lerp(orange, heat); l.material.emissive.copy(orange); l.material.emissiveIntensity = heat * 0.55; }
  };
  const word = (s, size, mat, depth) => { const w = k.word(s, size, mat, depth); w.userData.letters.forEach((l) => { l.userData.base = l.material.color.clone(); l.userData.heat = 0; l.material.fog = false; if (mat === k.mats.typeW) l.userData.heat = -1; }); return w; };
  const centre = (l) => { const b = l.geometry.boundingBox; return l.userData.x0 + (b.min.x + b.max.x) / 2; };

  // ---- the eight pieces
  const rowX = ROWS.map((r) => { const w = k.word(r, 0.44, k.mats.typeB); const L = w.userData.letters, off = -1.95 + w.userData.w / 2; return L.map((l) => [l.userData.x0 + l.geometry.boundingBox.min.x + off, l.userData.x0 + l.geometry.boundingBox.max.x + off]); });
  const span = [[0, 0, 3], [0, 3, 7], [1, 0, 1], [1, 1, 3], [1, 3, 6], [1, 6, 8], [2, 0, 10], [2, 10, 11]];
  // k.word gives a letter for every character, the spaces included
  const solid = ROWS.map((r) => [...r].map((c, i) => (c === " " ? -1 : i)).filter((i) => i >= 0));
  const pieces = PIECES.map((p, i) => {
    const front = add(new T.Group()), rear = add(new T.Group());
    const fs = k.slab(0.5, k.mats.cobalt), bs = k.slab(0.5, k.mats.white); front.add(fs); rear.add(bs);
    const num = word(p.n, i === HERO ? 0.66 : 0.31, k.mats.typeW, 0.06), txt = word(p.w, 0.44, k.mats.typeB, 0.05);
    num.position.set(0, i === HERO ? -0.23 : -0.108, 0.25); front.add(num);
    const turn = new T.Group(); turn.rotation.x = PI; turn.position.z = -0.25; rear.add(turn); turn.add(txt); txt.position.y = -0.13;
    const [r, a, b] = span[i], idx = solid[r].slice(a, b), left = rowX[r][idx[0]][0], right = rowX[r][idx[idx.length - 1]][1];
    return { ...p, i, front, rear, fs, bs, num, txt, left, right, mid: (left + right) / 2 };
  });
  // where the panel is cut, from the type itself
  const gap = (a, b) => (pieces[a].right + pieces[b].left) / 2;
  const cut = { a: gap(0, 1), b: gap(2, 3), c: gap(3, 4), d: gap(4, 5), e: gap(6, 7) };
  const box = [[-2.3, cut.a], [cut.a, 2.3], [-2.3, cut.b], [cut.b, cut.c], [cut.c, cut.d], [cut.d, 2.3], [-2.3, cut.e], [cut.e, 2.3]];
  // the cut that frees each side [left, right, top, bottom]; -1: an outer edge
  const freed = [[-1, 2, -1, 0], [2, -1, -1, 0], [-1, 6, 0, 1], [6, 4, 0, 1], [4, 3, 0, 1], [3, -1, 0, 1], [-1, 5, 1, -1], [5, -1, 1, -1]];
  const seams = [[0, 0.8, 4.6, 0], [0, -0.5, 4.6, 0], [cut.a, 1.45, 1.3, 1], [cut.d, 0.15, 1.3, 1], [cut.c, 0.15, 1.3, 1], [cut.e, -1.3, 1.6, 1], [cut.b, 0.15, 1.3, 1]];
  const spreadX = [];
  [0, 1, 2].forEach((r) => { const L = PIECES.map((p, i) => i).filter((i) => PIECES[i].row === r), w = L.reduce((s, i) => s + PIECES[i].wide, 0) + 0.14 * (L.length - 1); let x = -w / 2; L.forEach((i) => { spreadX[i] = x + PIECES[i].wide / 2; x += PIECES[i].wide + 0.14; }); });
  const typed = {}; { let n = 0; [0, 1, 2, 3, 4, 5].forEach((i) => pieces[i].txt.userData.letters.forEach((l, j) => (typed[i + "." + j] = 7.8 + 0.055 * n++))); typed["7.0"] = 8.76; }

  const q = new T.Quaternion(), eul = new T.Euler(0, 0, 0, "YXZ"), off = new T.Vector3();
  const half = (g, x, y, z, a, b, s, c = 0) => { g.position.set(x, y, z); g.quaternion.setFromEuler(eul.set(a, b, c)); g.scale.setScalar(Math.max(s, 1e-4)); g.visible = s > 0.002; };
  const whole = (p, x, y, z, a, b, s = 1, c = 0) => {
    q.setFromEuler(eul.set(a, b, c));
    for (const [g, side] of [[p.front, 0.25], [p.rear, -0.25]]) { off.set(0, 0, side * s).applyQuaternion(q); half(g, x + off.x, y + off.y, z + off.z, a, b, s, c); }
  };
  const size = (p, x0, x1, y0, y1, r) => { p.fs.userData.size(x0, x1, y0, y1, r && [r[0], r[1], r[3], r[2]]); p.bs.userData.size(x0, x1, y0, y1, r && [r[0], r[1], r[3], r[2]]); };

  // ---- the neighbours in the list
  const stack = ["101829", "101831", "101832", "101833", "101834"].map((n, i) => { const g = add(new T.Group()); g.add(k.block(4, 1.6, 1, k.mats.white, 0.2)); const w = k.text(n, 0.66, k.mats.typeB, 0.06); w.position.set(0, -0.23, 0.5); g.add(w); return { g, i, y: i ? 2.5 + 1.7 * i : 0.8, lands: [3.72, 3.95, 4.25, 4.55, 4.8][i] }; });
  const hot = (c, i) => { const m = k.glow(c, i); m.fog = false; return m; };
  const streak = mesh(new T.BoxGeometry(4.02, 0.07, 0.05), hot("#ff7a1a", 1.7), false);
  const blade = mesh(new T.BoxGeometry(1, 1, 1), hot("#ff7a1a", 1.8), false);
  const seam = seams.map(([, , l, v]) => mesh(new T.BoxGeometry(v ? 0.035 : l, v ? l : 0.035, 0.03), hot("#ff8a2a", 2), false));

  // ---- the ring: magnifier, then the way into the AI
  const ring = add(new T.Group()), rimM = k.rim("#3f68ff", 1.5, 1), hoopA = k.hoop(rimM), hoopB = k.hoop(k.shine()), wire = k.hoop(hot("#ff7a1a", 1.6));
  hoopA.renderOrder = 7; hoopB.renderOrder = 8; wire.renderOrder = 6; ring.add(hoopA, hoopB, wire);
  const paneM = new T.MeshPhysicalMaterial({ color: "#f7faff", roughness: 0.5, transparent: true, opacity: 0.06, envMap: k.envMap, envMapIntensity: 0.4, side: T.DoubleSide, depthWrite: false, fog: false });
  const pane = new T.Mesh(new T.CircleGeometry(1, 96), paneM); pane.renderOrder = 4; ring.add(pane);
  const tag = new T.Group(); tag.add(k.block(1.15, 0.72, 0.4, k.mats.cobalt, 0.16)); { const w = k.text("AI", 0.42, k.mats.typeW, 0.05); const b = w.userData.mesh.geometry.boundingBox; w.position.set(0, -(b.min.y + b.max.y) / 2 - 0.02, 0.2); tag.add(w); tag.traverse((o) => (o.castShadow = false)); } ring.add(tag);

  // ---- the counter
  const counter = add(new T.Group()), plate = k.block(1.75, 1.2, 0.7, k.mats.white, 0.18); plate.position.x = -0.6; counter.add(plate);
  { const w = k.text("R's", 0.6, k.mats.typeB, 0.06); w.position.set(-0.6, -0.21, 0.35); counter.add(w); }
  const cube = new T.Group(); cube.position.x = 0.95; counter.add(cube); cube.add(k.block(1.12, 1.12, 1.12, k.mats.cobalt, 0.16));
  const faces = [];
  ["?", "1", "2", "3"].map((c, i) => { const f = new T.Group(), w = k.text(c, 0.68, k.mats.typeW, 0.05); w.position.set(0, -0.24, 0.56); f.add(w); f.rotation.x = -i * (PI / 2); cube.add(f); return f; }).forEach((f) => faces.push(f));
  const beam = mesh(new T.BoxGeometry(0.09, 1.95, 0.05), new T.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, fog: false }), false);

  // ---- the letters that have to be worked out
  const ghostM = new T.MeshPhysicalMaterial({ color: "#5f82ff", roughness: 0.18, transparent: true, opacity: 0.5, envMap: k.envMap, envMapIntensity: 0.7, fog: false, emissive: orange, emissiveIntensity: 0 });
  const gw = k.word("strawberry", 0.455, ghostM, 0.16), ghosts = gw.userData.letters.map((l, i) => { const g = add(new T.Group()), b = l.geometry.boundingBox, x = l.userData.x0 + (b.min.x + b.max.x) / 2, y = (b.min.y + b.max.y) / 2; const m = new T.Mesh(l.geometry, l.material); m.position.set(-(b.min.x + b.max.x) / 2, -y, -0.08); m.castShadow = true; m.renderOrder = 9; g.add(m); return { g, m, x, y: y - 0.14, i }; });
  const mixed = [5, 4, 2, 7, 6, 8, 3, 9, 1, 0]; // the place each letter first comes up in
  const thread = ghosts.map(() => { const m = mesh(new T.BoxGeometry(0.016, 1, 0.016), new T.MeshBasicMaterial({ color: "#2f5bff", transparent: true, opacity: 0, fog: false }), false); m.renderOrder = 5; return m; });

  const digits = pieces[HERO].num.userData.letters, dx = digits.map(centre);
  const digitX = (f) => { const i = clamp(Math.floor(f), 0, 4); return lerp(dx[i], dx[i + 1], f - i); };

  return (now, view) => {
    const t = now < 0 || now >= 26.7 ? 0 : now; // the last moments are the first: the loop has no seam
    const live = prog(t, 0, 0.3) * (1 - prog(t, 26.3, 26.7)); // drifting starts and ends at nothing
    const bob = (i, s = 0.04) => Math.sin(t * 2.1 + i * 1.7) * s * live;

    // ================= camera
    const D = tr(t, [[0, 20.5], [2.5, 19.9], [2.9, 18.9, "out"], [3.68, 18.7, "line"], [4.4, 30], [5.68, 29.6, "line"], [6.45, 21], [7.3, 20.7, "line"], [7.95, 27], [9.72, 26.6], [10.24, 25.8, "line"], [10.46, 27.2, "out"], [12.4, 26.6], [13.3, 24.5], [13.5, 24.5], [14.45, 23.3], [15.6, 23.2, "line"], [16.4, 23], [19.9, 22.8, "line"], [21.8, 21.5], [22.7, 22], [25, 21.8, "line"], [26.4, 20.5]]);
    const yaw = tr(t, [[3.7, 0], [4.4, -8], [5.65, 6], [6.45, 0], [7.3, 0], [7.95, -14], [9.72, 0], [10.3, 0], [10.8, -12], [12.4, 10], [13.3, 0], [16, 0], [16.6, -7], [18.95, 5], [19.95, 0], [21.7, -14], [22.7, 0], [23.4, 3], [25, -2], [26.4, 0]]);
    const pitch = tr(t, [[0, 11], [3.7, 11], [4.4, 1.5], [7.3, 1.5], [8, 5], [9.7, 3], [10.8, 9], [12.4, 1.5], [13.3, 0], [19.95, 0], [21.7, -4.5], [22.7, 0], [25, 0], [26.4, 11]]);
    const Lz = tr(t, [[5.7, 0], [6.45, 1.8], [7.3, 1.8], [7.95, 0], [12.45, 0], [13.3, 8.5], [25, 8.5], [26.4, 0]]);
    const Ly = tr(t, [[3.7, 0.8], [4.4, 2.5], [7.3, 2.5], [7.95, CY], [25, CY], [26.4, 0.8]]) + shake(t, 6.52, 0.05) + shake(t, 12.24, 0.05) + shake(t, 14.76, 0.08) + 0.3 * bump(t, 18.95, 1);
    const ya = yaw * RAD, pa = pitch * RAD;
    view.focus.set(0, Ly, Lz);
    view.cam.position.set(D * Math.sin(ya) * Math.cos(pa), Ly + D * Math.sin(pa), Lz + D * Math.cos(ya) * Math.cos(pa));
    view.cam.lookAt(0, Ly, Lz);
    view.sx = 0.5 - U; view.sy = 0.5 - V;
    view.fog.near = D + 6; view.fog.far = D + 42;

    // ================= the block of the title
    const hero = pieces[HERO], yawB = tr(t, [[0, -10], [3.7, -10], [4.4, 0], [25, 0], [26.4, -10]]) * RAD;
    const ringAt = tr(t, [[0.12, 0], [0.34, 1], [0.39, 1], [0.61, 2], [0.66, 2], [0.88, 3], [0.93, 3], [1.15, 4], [1.2, 4], [1.42, 5], [1.75, 5], [2.15, 0], [2.45, 2.5]]);
    const sweep = tr(t, [[17.19, -0.6], [17.95, 5.6, "line"]]);
    digits.forEach((l, i) => {
      const lens = t < 3.45 ? clamp(1.25 - Math.abs(ringAt - i) * 1.5) * tr(t, [[0, 1], [3.35, 1], [3.45, 0]]) : 0;
      const scan = t > 17.1 && t < 18.1 ? clamp(1 - Math.abs(sweep - i) * 0.9) : 0;
      const kick = bump(t, 24.95, 0.32), dip = t > 20.1 && t < 21 ? bump(t, 20.16 + ((i * 3) % 6) * 0.11, 0.18) : 0;
      tune(l, { s: 1 + 0.12 * Math.max(lens, scan, kick) - 0.06 * dip, z: 0.18 * Math.max(lens, scan, kick) - 0.1 * dip });
    });
    const spreadS = tr(t, [[12.45, 1], [12.95, 0.7]]), back8 = tr(t, [[12.9, 0], [13.35, -0.8]]);
    const burst = E.back(prog(t, 10.3, 10.62)), grow = E.back(prog(t, 7.3, 7.78));

    pieces.forEach((p) => {
      const i = p.i, h = ROW_H[p.row], isHero = i === HERO, L = p.txt.userData.letters;
      // letters: typed on, the r's warm at the reveal and behind the glass
      L.forEach((l, j) => {
        const at = typed[i + "." + j], r = isHero ? REDS.indexOf(j) : -1;
        if (at !== undefined) { const f = prog(t, at, at + 0.12); tune(l, { show: t >= at, s: 1, z: 0 }); l.position.z = (1 - out(f)) * 0.6; }
        else {
          const on = r < 0 ? 0 : t < 8 ? prog(t, 6.82 + r * 0.12, 6.9 + r * 0.12) * (1 - prog(t, 7.35, 7.6)) : prog(t, 19.11 + r * 0.12, 19.19 + r * 0.12);
          const hop = r < 0 ? 0 : bump(t, 6.82 + r * 0.12, 0.3) + bump(t, 19.11 + r * 0.12, 0.3);
          tune(l, { heat: on, s: 1 + 0.08 * hop, z: 0.1 * on + 0.2 * hop });
        }
      });

      if (t < 7.3 || t >= 25) {
        if (!isHero) { p.front.visible = p.rear.visible = false; return; }
        const y = tr(t, [[0, 0.75], [3.72, 0.75], [4.02, 2.5, "back"], [25, yAt(0.39, 23)], [25.78, 0.75], [26, 0.75]]) + (t > 4.1 && t < 7.3 ? bob(0) : 0), z = tr(t, [[5.7, 0], [6.15, 1.8, "back"], [25, 8.5], [26.4, 0]]);
        size(p, -2, 2, -0.8, 0.8); p.txt.position.x = 0; p.num.position.x = 0;
        whole(p, 0, y + 0.05 * bump(t, 25.78, 0.2), z, t < 25 ? PI * smooth(prog(t, 6.3, 6.7)) : 0, yawB);
        return;
      }
      if (t < 10.3) {
        // one white panel: every piece is there, edge to edge, until it is cut
        const bottom = tr(t, [[7.3, -0.8], [7.75, -2.1, "back"]]), g = grow, H = [1.3 * clamp(g, 0.001, 1.2), 1.3 * clamp(g, 0.001, 1.2), 1.6];
        const y2 = bottom + 0.8, y1 = bottom + 1.6 + H[1] / 2, y0 = bottom + 1.6 + H[1] + H[0] / 2, y = [y0, y1, y2][p.row];
        const edge = lerp(2, 2.3, g), fit = (x) => (Math.abs(x) > 2.29 ? Math.sign(x) * edge : x), join = lerp(2, box[HERO][1], clamp(g));
        const x0 = i === 7 ? join : fit(box[i][0]), x1 = isHero ? join : fit(box[i][1]);
        const open = freed[i].map((c) => (c < 0 ? 0.2 : 0.2 * out(prog(t, CUTS[c], CUTS[c] + 0.12)))), part = freed[i].map((c) => (c < 0 ? 0 : 0.03 * out(prog(t, CUTS[c], CUTS[c] + 0.1))));
        const show = isHero || g > 0.03, cx = (x0 + x1) / 2, hh = H[p.row] / 2;
        size(p, x0 - cx + part[0], x1 - cx - part[1], -hh + part[2], hh - part[3], open);
        p.txt.position.x = lerp(0, p.mid - cx, isHero ? clamp(g) : 1); p.num.position.x = 0;
        const lean = tr(t, [[8.8, 0], [9.5, -6], [10.2, -2]]) * RAD, z = tr(t, [[7.3, 1.8], [7.9, 0]]);
        whole(p, cx, tr(t, [[7.3, 2.5], [7.8, CY]]) + y * Math.cos(lean) + bob(3, 0.03), z + y * Math.sin(-lean) * -1 + 0.06 * bump(t, 9.74, 0.5), PI + lean, 0, show ? 1 : 0);
        return;
      }
      // pieces apart
      const cx0 = (box[i][0] + box[i][1]) / 2, w0 = box[i][1] - box[i][0], w = lerp(w0, p.wide, clamp(burst, 0, 1.05)), hh = h / 2;
      size(p, -w / 2, w / 2, -hh, hh);
      p.txt.position.x = lerp(p.mid - cx0, 0, clamp(burst)); p.num.position.x = 0;
      const loose = clamp(burst) * (1 - prog(t, 12.4, 12.9)), fl = prog(t, FLIP[i], FLIP[i] + 0.4), jump = Math.sin(PI * fl) * (isHero ? 1 : 0.5);
      const X = lerp(cx0, spreadX[i], burst) * spreadS, Y = CY + lerp(PANEL_Y[p.row], SPREAD_Y[p.row], burst) * spreadS, Z = (hash(i + 3) - 0.5) * 0.7 * loose + jump + back8;
      const tiltA = (hash(i + 9) - 0.5) * 8 * RAD * loose, tiltB = (hash(i + 21) - 0.5) * 8 * RAD * loose;
      if (t < 13.45) { whole(p, X, Y + bob(i, 0.05) * loose, Z, PI + PI * E.back(fl) + tiltA, tiltB, spreadS); return; }

      // the numbers go through the ring; the words cannot
      const go = 13.5 + (isHero ? 7 : i > HERO ? 6 : i) * 0.07;
      if (isHero) {
        const f = prog(t, go, go + 0.34), z = tr(t, [[go, -0.8], [go + 0.34, 8.5, "back"]]), y = tr(t, [[go, Y], [go + 0.32, yAt(0.568, 24.5)], [15.6, yAt(0.568, 24.5)], [16.25, yAt(0.39, 23)]]);
        half(p.front, X * (1 - smooth(f)), y + (t > 14.6 ? bob(1) : 0), z, 0, 0, lerp(0.7, 1, smooth(f)));
      } else {
        const f = prog(t, go, go + 0.8), side = i % 2 ? 1 : -1, z = lerp(-0.8, 38, f * f * 0.75 + f * 0.25);
        half(p.front, X + side * 3.6 * smooth(prog(z, 5, 34)), Y + (hash(i) - 0.3) * 2.4 * smooth(prog(z, 6, 34)), z, -f * 1.2, side * f * 0.8, f >= 1 ? 0 : 0.7);
      }
      const gy = yAt(0.338, 28.4) - CY, turn = PI * smooth(prog(t, 14.22 + i * 0.012, 14.6 + i * 0.012)), hit = 14.76 + (i % 4) * 0.02;
      const zw = tr(t, [[14.2, -1.05], [hit, 4.62, "fall"], [hit + 0.14, 4.05, "out"], [hit + 0.3, 4.62, "fall"], [hit + 0.42, 4.5, "out"]]), press = bump(t, hit - 0.02, 0.13) + 0.5 * bump(t, hit + 0.28, 0.1);
      const sag = 0.15 * smooth(prog(t, 15.0, 15.5));
      if (isHero) {
        const s = tr(t, [[15.6, 0.7], [16.2, 0.9]]), gone = t >= 19.98;
        half(p.rear, X * (1 - smooth(prog(t, 15.6, 16.2))), tr(t, [[14.2, Y], [14.74, Y + gy], [15.6, Y + gy - 0.15], [16.2, yAt(0.262, 27)]]) - (t < 15.6 ? sag : 0) + 0.15 * (t < 15.6 ? prog(t, 15.0, 15.5) * 0 : 0), zw, turn, 0, gone ? 0 : s);
      } else {
        const f = Math.max(0, t - 15.58 - hash(i) * 0.12);
        half(p.rear, X + (hash(i + 5) - 0.5) * 2.2 * f, lerp(Y, Y + gy, smooth(prog(t, 14.2, 14.74))) - sag - 11 * f * f, zw - f * 1.4, turn + f * (3 + 3 * hash(i)), f * (hash(i + 2) - 0.5) * 6, t > 16.7 ? 0 : 0.7);
      }
      p.rear.scale.z *= 1 - 0.4 * clamp(press);
    });

    // ================= the list
    stack.forEach((s) => {
      s.g.visible = t > 3.7 && t < 7.1;
      if (!s.g.visible) return;
      const f = prog(t, s.lands - 0.34, s.lands), leave = prog(t, 6.48, 6.85), y = s.i ? s.y + 14 * (1 - f * f) + 0.16 * bump(t, s.lands, 0.16) : tr(t, [[3.72, -0.9], [4.02, 0.8, "back"]]);
      s.g.position.set(0, y + (s.i ? 16 : -6) * leave * leave, -0.8 * leave); s.g.rotation.set(0, 0, 0);
    });
    streak.visible = t > 5.28 && t < 5.95; streak.position.set(0, tr(t, [[5.3, 9.8], [5.7, 2.5]]), 0.54 + (t > 5.7 ? 2 * prog(t, 5.7, 6.1) : 0)); streak.scale.y = tr(t, [[5.3, 5], [5.7, 1], [5.9, 0.01]]);

    // ================= the cursor that becomes the blade
    {
      blade.visible = t > 7.74 && t < 10.45;
      const n = clamp(Math.floor((t - 7.8) / 0.055), -1, 15), seq = [0, 1, 2, 3, 4, 5].flatMap((i) => pieces[i].txt.userData.letters.map((l, j) => [i, j]));
      const [ci, cj] = t > 8.74 ? [7, 0] : seq[clamp(n, 0, 14)], P = pieces[ci], w = P.txt.userData.letters[cj].geometry.boundingBox;
      const cx = n < 0 ? -2 : P.mid + P.txt.userData.letters[cj].userData.x0 + w.max.x + 0.09, cy = PANEL_Y[P.row];
      const wait = [2.9, 2.4];
      let x = cx, y = cy, z = 0.62, L = 0.66, W = 0.055, a = 0;
      const up = smooth(prog(t, 8.9, 9.4));
      x = lerp(x, 0, up); y = lerp(y, wait[0], up) + 0.5 * bump(t, 8.9, 0.5); z = lerp(z, 1.4, up); L = lerp(L, 5, up); W = lerp(W, 0.045, up); a = up * (PI / 2) + 0.12 * bump(t, 9.5, 0.24); y += 0.25 * smooth(prog(t, 9.5, 9.7));
      CUTS.forEach((c, j) => {
        if (t < c - 0.035) return;
        const [sx, sy, len, v] = seams[j], f = prog(t, c - 0.035, c);
        x = lerp(x, sx, f); y = lerp(y, sy, f); L = lerp(L, len + 0.5, f); a = lerp(a, v ? 0 : PI / 2, f); z = 0.62 + 0.5 * (1 - bump(t, c - 0.035, 0.07));
      });
      const away = prog(t, 10.2, 10.42); y += away * away * 7;
      blade.position.set(x, y + CY, z); blade.rotation.z = a; blade.scale.set(W, L, 0.05);
      seam.forEach((m, j) => { const f = prog(t, CUTS[j], CUTS[j] + 0.22); m.visible = f > 0 && f < 1; m.position.set(seams[j][0], CY + seams[j][1], 0.5); m.scale.set(seams[j][3] ? 1 - f : 1, seams[j][3] ? 1 : 1 - f, 1); });
    }

    // ================= the ring
    {
      const small = t < 3.75, big = t > 12.3;
      ring.visible = small || big;
      const lx = digitX(small ? ringAt : 0), c = Math.cos(-10 * RAD), s = Math.sin(-10 * RAD), rest = [digitX(0) * c + 0.72 * s + 0.03, 0.85, -digitX(0) * s + 0.72 * c];
      if (small) {
        const quitting = prog(t, 3.4, 3.72);
        ring.position.set(lx * c + 0.72 * s + 0.03, 0.85 + quitting * quitting * 9 + 0.12 * bump(t, 3.3, 0.12) * -1, -lx * s + 0.72 * c);
        ring.rotation.set(0, -10 * RAD + 22 * RAD * Math.sin((prog(t, 2.55, 2.97) * 4) * PI) * (1 - prog(t, 2.8, 3)), -15 * RAD * E.back(prog(t, 3.1, 3.28)) * (1 - quitting));
      } else {
        const g = smooth(prog(t, 25, 25.9)), high = yAt(0.272, 26.5), Rz = 5;
        const y = tr(t, [[12.3, 9.6], [12.95, yAt(0.385, 28), "out"], [15.6, yAt(0.385, 28)], [16.3, high], [25, high]]);
        // home by way of the block's right side, out to the viewer, then onto the first digit
        const land = E.back(prog(t, 26.2, 26.55)), hover = [2.5, 2, 3.4], call = bump(t, 25.98, 0.42);
        const px = lerp(lerp(0, hover[0], g), rest[0], land), py = lerp(lerp(y, hover[1], g), rest[1], land), pz = lerp(lerp(Rz, hover[2] + tr(t, [[25, 8.5], [26.4, 0]]) * 0.55, g), rest[2], land) + 2.2 * call;
        ring.position.set(px, py, pz);
        ring.rotation.set(0, tr(t, [[25, 0], [25.5, 1.1], [26, 0.2], [26.5, -10 * RAD]]), 0);
      }
      const R = big ? tr(t, [[12.4, 1.9], [13.2, 2.62], [15.6, 2.62], [16.3, 2.12], [25, 2.12], [25.8, 0.5]]) : 0.5, tube = lerp(0.055, 0.13, prog(R, 0.5, 2.9));
      hoopA.userData.size(R, tube); hoopB.userData.size(R, tube); wire.userData.size(R, tube * 0.3);
      pane.scale.setScalar(R);
      paneM.opacity = small ? 0.06 : tr(t, [[15.6, 0.07], [16.15, 0.86], [18.93, 0.86], [19.08, 0.07], [19.8, 0.07], [19.98, 0.97], [24.7, 0.97], [25, 0.06]]);
      const heat = small ? 1.6 : 1.1 + 1.4 * prog(t, 12.9, 13.35) * (1 - prog(t, 14.4, 15)) + 1.6 * bump(t, 13.36, 0.3) + 0.8 * bump(t, 14.74, 0.25) + 1.2 * bump(t, 23.8, 0.35) + 0.5 * prog(t, 25, 26);
      wire.material.color.set("#ff7a1a").multiplyScalar(heat);
      const ts = small ? 0 : tr(t, [[12.6, 0], [12.95, 1, "back"], [24.8, 1], [25.05, 0]]) * (1 + 0.28 * bump(t, 13.36, 0.3));
      tag.visible = ts > 0.01; tag.scale.setScalar(Math.max(ts, 0.001)); tag.position.set(0, R + 0.14, 0.3);
    }

    // ================= the counter
    {
      const y0 = yAt(0.553, 23), into = smooth(prog(t, 24.45, 24.85)), up = E.back(prog(t, 16.2, 16.55));
      counter.visible = t > 16.2 && t < 24.86;
      counter.position.set(0, lerp(lerp(-1.2, y0, up), yAt(0.39, 23), into), 8.5 - 0.25 * into); counter.scale.setScalar(Math.max(0.001, 1 - into));
      const turns = tr(t, [[17.95, 0], [18.31, 14], [18.6, 5], [18.92, 16, "back"], [23.55, 16], [23.72, 17], [23.76, 17], [23.92, 18], [23.95, 18], [24.14, 19, "back"]]);
      cube.rotation.x = turns * (PI / 2); faces.forEach((f, i) => (f.visible = Math.cos((turns - i) * (PI / 2)) > 0.2)); cube.position.z = -0.1 + 0.12 * bump(t, 18.9, 0.2); cube.scale.setScalar(1 + 0.1 * bump(t, 24.05, 0.25));
      beam.visible = t > 17.19 && t < 17.95; beam.position.set(digitX(clamp(sweep, 0, 5)) + (sweep < 0 ? sweep * 0.56 : sweep > 5 ? (sweep - 5) * 0.56 : 0), yAt(0.39, 23), 9.2);
      beam.material.opacity = 0.85 * Math.min(prog(t, 17.19, 17.27), 1 - prog(t, 17.87, 17.95));
    }

    // ================= letters worked out from a number
    {
      const top = yAt(0.39, 23) + 0.7, lineY = yAt(0.236, 24.6);
      ghosts.forEach((o) => {
        const i = o.i, r = REDS.indexOf(i), slot = mixed[i], born = 20.16 + slot * 0.055, home = 20.96 + i * 0.06;
        const a = out(prog(t, born, born + 0.5)), b = E.back(prog(t, home, home + 0.26)), wob = t > 21.9 ? Math.sin(t * 7 + i * 1.3) * 0.035 * (1 - prog(t, 22.6, 22.9)) : 0;
        const lx = (slot - 4.5) * 0.36, ly = lineY - 0.05 + (hash(i + 4) - 0.5) * 1.1 + bob(i, 0.08);
        let x = lerp(lerp(lx * 0.8, lx, a), o.x, b), y = lerp(lerp(top - 0.5, ly, a), lineY + o.y, b) + wob, z = lerp(8.4, 5.6, a), s = lerp(0.3, 1, a), rot = (hash(i + 8) - 0.5) * 2.4 * a * (1 - b), ry = (hash(i + 1) - 0.5) * 2 * (1 - b);
        if (r >= 0) {
          const f = smooth(prog(t, 23.27 + r * 0.17, 23.6 + r * 0.17)), u = 1 - f, X2 = 0.95, Y2 = yAt(0.553, 23);
          x = u * u * x + 2 * u * f * -3.3 + f * f * X2; y = u * u * y + 2 * u * f * 2.1 + f * f * Y2; z = lerp(z, 9.1, out(f)) + 0.8 * Math.sin(PI * f); s *= 1 - 0.75 * f; rot += f * 5; if (f >= 1) s = 0;
        } else { const f = fall(prog(t, 24.19 + i * 0.012, 24.52 + i * 0.012)); y = lerp(y, top - 0.6, f); x *= 1 - 0.45 * f; s *= 1 - f; }
        o.g.visible = t > born && t < 25 && s > 0.01; o.g.position.set(x, y, z); o.g.rotation.set(0, ry, rot); o.g.scale.setScalar(Math.max(s, 0.001));
        const warm = r < 0 ? 0 : prog(t, 23, 23.2);
        o.m.material.opacity = lerp(lerp(0.5, 0.86, b), 1, warm); o.m.material.color.set("#3a62fa").lerp(orange, warm); o.m.material.emissiveIntensity = warm * 0.5;
        const l = thread[i], f = prog(t, 21.56, 21.8) * (1 - prog(t, 22.2, 22.6)), yb = top - 0.6, yt = lineY - 0.22;
        l.visible = f > 0; l.position.set(o.x, (yb + yt) / 2, 5.6); l.scale.y = yt - yb; l.material.opacity = 0.55 * f + 0.4 * bump(t, 21.66 + i * 0.02, 0.2);
      });
    }
  };
};
