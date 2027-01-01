/* S003, the introduction: the whole film as one function of time, after Franklin's storyboard.
   A white table seen from above. Cobalt glass discs = the seven AIs, the big white disc = the human.
   The script page and the cover are the two sides of one card, so the last flip of the cover is the first frame.
   Everything is placed in table coordinates: x right, y up the picture, z off the table towards the eye. */
import * as T from "three";
import { staticFile } from "remotion";
import { back, hash, lerp, out, picture, prog, smooth } from "../film/kit";

const cover = picture(staticFile("S003/cover.png"));
const PI = Math.PI, RAD = PI / 180, END = 27.2;
const E = { smooth, out, back: (k) => back(k, 1.5), line: (k) => k, fall: (k) => k * k, roll: (k) => 1 - (1 - k) * (1 - k) };
// one value over time: [[time, value], [time, value, easing into it], ...]
const tr = (t, keys) => {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++)
    if (t < keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], E[keys[i][2] || "smooth"](prog(t, keys[i - 1][0], keys[i][0])));
  return keys[keys.length - 1][1];
};
// several values over time; a key names only what changes
const track = (first, keys) => { let now = first; return keys.map(([at, v, e]) => [at, (now = { ...now, ...v }), e]); };
const at = (t, keys) => {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++)
    if (t < keys[i][0]) { const a = keys[i - 1][1], b = keys[i][1], f = E[keys[i][2] || "smooth"](prog(t, keys[i - 1][0], keys[i][0])), o = {}; for (const n in b) o[n] = lerp(a[n], b[n], f); return o; }
  return keys[keys.length - 1][1];
};
const bump = (t, from, d) => (t < from || t > from + d ? 0 : Math.sin((PI * (t - from)) / d)); // up and back once
const ringing = (t, from, size, f = 5, d = 7) => (t < from ? 0 : size * Math.exp(-(t - from) * d) * Math.sin((t - from) * f * 2 * PI));

const U = 0.46, V = 0.35; // where the camera's target sits in the picture
const across = 0.2597, down = 0.4617; // the picture's width and height, one unit away

const TEAM = [["Michael", "Chief"], ["Tommy", "Trends"], ["CJ", "Hooks"], ["Niko", "Script"], ["Franklin", "Visuals"], ["Jason", "Edit"], ["Trevor", "Channel"]];
const NIKO = 3, JASON = 5;
const LAND = [3.26, 3.43, 3.58, 3.72, 3.85, 3.97, 4.08]; // each disc meets the table
const THINK = [6.3, 6.77, 6.46, 7.08, 6.6, 6.92, 7.24]; // each lights up alone
const JURY = { 2: [0, 9.46, 11.86], 4: [1, 9.6, 12.16], 6: [2, 9.74, 12.57], 5: [3, 9.88, 99] }; // place in the row, arrives, says yes
const TYPED = [["I'm an AI.", 0.03, 0.62], ["I wrote", 1.03, 1.4], ["this video.", 1.44, 1.86], ["I can't", 2.17, 2.46], ["post it.", 2.56, 2.86]];

// seven places on an oval, evenly spaced along it, from the top and then to the left
const oval = (i, a, b, cy) => {
  const N = 720, P = []; let L = 0;
  for (let j = 0; j <= N; j++) { const q = PI / 2 + (j / N) * 2 * PI, x = a * Math.cos(q), y = b * Math.sin(q); if (j) L += Math.hypot(x - P[j - 1][0], y - P[j - 1][1]); P.push([x, y, L]); }
  const p = P.find((o) => o[2] >= (i / 7) * L - 1e-9); return { x: p[0], y: cy + p[1] };
};

export const build = (k) => {
  // the table is the kit's floor; the stage is turned so that x, y, z above hold (a half turn, so its own inverse)
  const stage = new T.Group(), M = new T.Matrix4().makeBasis(new T.Vector3(-1, 0, 0), new T.Vector3(0, 0, 1), new T.Vector3(0, 1, 0));
  stage.quaternion.setFromRotationMatrix(M); k.scene.add(stage);
  const envMapRotation = new T.Euler().setFromRotationMatrix(M);
  const floor = new T.Mesh(new T.PlaneGeometry(260, 260), k.mats.floor); floor.rotation.x = -PI / 2; floor.receiveShadow = true; k.scene.add(floor);
  const own = (m, o = {}) => { const c = m.clone(); c.envMap = k.envMap; c.envMapRotation = envMapRotation; c.fog = false; Object.assign(c, o); return c; };
  const mat = { typeW: own(k.mats.typeW), typeB: own(k.mats.typeB), white: own(k.mats.white), cobalt: own(k.mats.cobalt), orange: own(k.mats.orange) };
  const mesh = (g, m, parent = stage, shadow = true) => { const o = new T.Mesh(g, m); o.castShadow = o.receiveShadow = shadow; parent.add(o); return o; };
  const group = (parent = stage) => { const g = new T.Group(); parent.add(g); return g; };
  const WHITE = new T.Color("#ffffff"), COBALT = new T.Color("#1238d6"), PALE = new T.Color("#a9bdf2");
  const type = (s, size, m, parent, x, y, z, depth = 0.05) => { const w = k.text(s, size, m, depth), b = w.userData.mesh.geometry.boundingBox; w.position.set(x, y - (s === "CJ" ? (b.min.y + b.max.y) / 2 : size * 0.36), z); w.userData.mesh.castShadow = false; parent.add(w); return w; };
  const fit = (s, size, wide) => { const w = k.text(s, size, mat.typeB).userData.w; return w > wide ? (size * wide) / w : size; };

  // ---- flat shapes with round corners
  const round = (w, h, r) => { const s = new T.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, PI / 2); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, PI / 2, PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, PI, 1.5 * PI); return s; };
  const plate = (w, h, d, r, hole) => {
    const e = Math.min(d * 0.3, 0.05), s = round(w - 2 * e, h - 2 * e, Math.max(r - e, 0.01)); if (hole) s.holes.push(hole);
    const g = new T.ExtrudeGeometry(s, { depth: d - 2 * e, bevelEnabled: true, bevelThickness: e, bevelSize: e, bevelSegments: 4, curveSegments: 20 }); g.translate(0, 0, -d / 2 + e); return g;
  };
  const tickOf = (m, parent) => { const g = group(parent), bar = (x, y, l, a) => { const c = mesh(new T.CapsuleGeometry(0.1, l, 8, 20), m, g); c.position.set(x, y, 0); c.rotation.z = a; }; bar(-0.24, -0.13, 0.34, 0.79); bar(0.15, 0.03, 0.72, -0.66); return g; };

  // ---- glass discs: one unit across the half, scaled to size
  const profile = [[0, 0.1], [0.9, 0.1]]; for (let j = 1; j <= 10; j++) { const q = (j / 10) * PI; profile.push([0.9 + 0.1 * Math.sin(q), 0.1 * Math.cos(q)]); } profile.push([0, -0.1]);
  const discGeo = new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)).reverse(), 128); discGeo.rotateX(PI / 2);
  const bodyOf = (lit) => {
    const u = { lit: { value: lit }, a: { value: 1 }, heat: { value: 0 } };
    const m = own(new T.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, depthWrite: false, envMapIntensity: 0.55 }));
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace("void main() {", "varying vec3 vL;void main() {vL=position;");
      sh.fragmentShader = sh.fragmentShader.replace("void main() {", "uniform float lit,a,heat;varying vec3 vL;void main() {")
        .replace("#include <color_fragment>", `float rr=length(vL.xy),ed=smoothstep(.88,.99,rr),gr=smoothstep(-1.,1.,dot(vL.xy,vec2(.5,.86)));
          vec3 cob=mix(vec3(.012,.085,.62),vec3(.03,.19,.9),gr);cob=mix(cob,vec3(.006,.05,.42),ed*.75);
          vec3 wht=mix(vec3(.86,.91,1.),vec3(1.),gr);wht=mix(wht,vec3(.45,.6,1.),ed*.7);
          diffuseColor.rgb=mix(cob,wht,lit);diffuseColor.a=a*mix(mix(.86,.93,lit),.98,ed);`)
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance+=diffuseColor.rgb*(.16+heat)+vec3(.12,.25,.6)*heat*.5;");
    };
    return { m, u };
  };
  const edgeM = k.rim("#cfe0ff", 3.2, 0.95);
  const poolM = (c) => new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: { value: new T.Color(c) }, a: { value: 0.5 } }, vertexShader: "varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: "uniform vec3 c;uniform float a;varying vec2 u;void main(){float r=length(u);gl_FragColor=vec4(c,a*(1.-smoothstep(.45,1.,r))*(.65+.35*smoothstep(.2,.7,r)));}" });
  const flat = new T.PlaneGeometry(2, 2);
  const discOf = (white) => {
    const g = group(), body = bodyOf(white ? 1 : 0), ink = own(white ? k.mats.typeB : k.mats.typeW), glassy = mesh(discGeo, body.m, g), edge = mesh(discGeo, edgeM, g, false), pool = mesh(flat, poolM(white ? "#a9c0ff" : "#3d74ff"), stage, false);
    edge.renderOrder = 1; pool.renderOrder = -2; pool.material.polygonOffset = true;
    const front = group(g), rear = group(g); rear.rotation.y = PI;
    return { g, body, ink, glassy, pool, front, rear, white };
  };
  // puts a disc down; `part` thins its shadow, because glass lets light through
  const place = (d, s, part) => {
    d.g.visible = d.pool.visible = s.s > 0.01 && s.show !== false; if (!d.g.visible) return;
    d.g.position.set(s.x, s.y, s.z); d.g.rotation.set(s.rx || 0, s.ry || 0, s.rz || 0, "ZYX"); d.g.scale.setScalar(s.s);
    const facing = Math.cos(s.ry || 0) * Math.cos(s.rx || 0) > 0; d.front.visible = facing && !s.blank; d.rear.visible = !facing;
    d.glassy.castShadow = part < (d.white ? 0.75 : 0.5);
    d.pool.position.set(s.x - 0.5 * s.z, s.y - 0.7 * s.z, 0.006); d.pool.scale.setScalar(s.s * (1.12 + 0.1 * s.z)); d.pool.material.uniforms.a.value = (d.white ? 0.3 : 0.62) * Math.exp(-0.45 * s.z) * Math.abs(Math.cos(s.ry || 0));
  };

  const discs = TEAM.map(([name, job], i) => {
    const d = discOf(false), n = fit(name, 0.56, 1.52);
    d.name = type(name, n, d.ink, d.front, 0, 0.14, 0.1, 0.04); d.job = type(job, 0.27, d.ink, d.front, 0, -0.42, 0.1, 0.03);
    d.dots = group(d.front); d.dot = [-1, 0, 1].map((x) => { const o = mesh(new T.SphereGeometry(0.075, 20, 14), d.ink, d.dots, false); o.position.set(x * 0.24, -0.42, 0.12); return o; });
    if (JURY[i] && i !== JASON) { d.tick = tickOf(d.ink, d.front); d.tick.position.set(0, -0.46, 0.13); }
    return d;
  });
  const jason = discs[JASON];
  jason.wait = type("Not yet", fit("Not yet", 0.3, 1.34), jason.ink, jason.front, 0, -0.44, 0.1, 0.03);
  type("License", fit("License", 0.42, 1.34), jason.ink, jason.rear, 0, 0.42, 0.1, 0.04);
  const boxHole = round(0.56, 0.56, 0.09), box = mesh(plate(0.76, 0.76, 0.09, 0.17, boxHole), jason.ink, jason.rear); box.position.set(0, -0.24, 0.14);
  const tick = tickOf(own(k.mats.orange, { emissive: new T.Color("#ff6a10"), emissiveIntensity: 0.25 }), jason.rear);

  const human = discOf(true);
  type("1", 0.66, human.ink, human.front, 0, 0.36, 0.1, 0.06); type("human", fit("human", 0.45, 1.4), human.ink, human.front, 0, -0.28, 0.1, 0.05);

  // ---- the counter in the middle of the ring
  const count = group(), digits = [1, 2, 3, 4, 5, 6, 7].map((n) => type(String(n), 1.05, mat.typeB, count, 0, 0.37, 0, 0.16)); const ais = type("AIs", 0.44, mat.typeB, count, 0, -0.48, 0, 0.12);
  [...digits, ais].forEach((d) => (d.userData.mesh.castShadow = true)); count.position.set(0, 0.55, 0.02);

  // ---- the card: the cover on one side, the script page on the other
  const CW = 4.5, CH = 8, card = group(), turn = group(card); mesh(plate(CW, CH, 0.12, 0.2), mat.white, turn);
  const art = cover.image || (() => { const c = globalThis.document.createElement("canvas"); c.width = 540; c.height = 960; const x = c.getContext("2d"), g = x.createLinearGradient(0, 0, 0, 960); g.addColorStop(0, "#0b45c0"); g.addColorStop(1, "#a9cbff"); x.fillStyle = g; x.fillRect(0, 0, 540, 960); return c; })();
  const tex = new T.Texture(art); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8; tex.needsUpdate = true;
  const faceGeo = new T.ShapeGeometry(round(CW, CH, 0.2), 20); { const P = faceGeo.attributes.position, Q = faceGeo.attributes.uv; for (let j = 0; j < P.count; j++) Q.setXY(j, P.getX(j) / CW + 0.5, P.getY(j) / CH + 0.5); }
  const face = mesh(faceGeo, own(new T.MeshPhysicalMaterial({ map: tex, roughness: 0.5, clearcoat: 0.6, clearcoatRoughness: 0.08, envMapIntensity: 0.25 })), turn); face.position.z = 0.064; face.castShadow = false;
  const page = group(turn); page.rotation.y = PI; page.position.z = -0.06;
  const SIZE = 0.53, LEFT = -1.88, TOP = 2.95, STEP = 0.76;
  const typed = TYPED.map(([s, from, to], r) => {
    const w = k.word(s, SIZE, mat.typeB, 0.06), L = w.userData.letters; w.position.set(LEFT + w.userData.w / 2, TOP - r * STEP, 0.01); page.add(w);
    const solid = L.filter((l, i) => { const ok = s[i] !== " "; if (!ok) w.remove(l); return ok; });
    return solid.map((l, i) => ({ l, when: from + ((to - from) * i) / (solid.length - 1), right: LEFT + w.userData.w / 2 + l.userData.x0 + l.geometry.boundingBox.max.x, y: w.position.y }));
  }).flat();
  const caret = mesh(new T.BoxGeometry(0.07, 0.64, 0.08), k.glow("#ff7a1a", 1.15), page, false);
  const post = group(page); post.position.set(-0.7, -1.35, 0.14); const postM = own(k.mats.cobalt), postInk = own(k.mats.typeW); mesh(plate(2.3, 0.92, 0.26, 0.45), postM, post); type("Post", 0.52, postInk, post, 0, 0, 0.13, 0.04);
  const glassOf = (g, c, p, s, parent) => { const o = k.glass(g, c, p, s); o.children[1].material.envMapRotation = envMapRotation; parent.add(o); return o; };
  const lid = glassOf(plate(2.7, 1.3, 0.62, 0.6), "#2f5cff", 1.6, 0.95, page);

  // ---- the gate
  const paneM = own(new T.MeshPhysicalMaterial({ color: "#dfe9ff", roughness: 0.25, transparent: true, opacity: 0.42, depthWrite: false, envMapIntensity: 0.5 }));
  const wings = [-1, 1].map((side) => { const g = group(), geo = plate(1.62, 5.1, 0.16, 0.2); const p = mesh(geo, paneM, g); p.castShadow = false; glassOf(geo, "#2f5cff", 1.5, 1, g); const bar = mesh(plate(0.13, 1.7, 0.2, 0.06), mat.cobalt, g); bar.position.set(-side * 0.6, 0, 0.14); return { g, side, geo, cast: p }; });
  const latch = mesh(plate(1.02, 0.3, 0.2, 0.15), mat.orange);

  // ---- the clash
  const spark = k.hoop(k.glow("#ff7a1a", 1.7)), wave = k.hoop(k.glow("#ff9a4a", 1.4)); stage.add(spark, wave);
  const halos = TEAM.map(() => { const h = k.hoop(new T.MeshBasicMaterial({ color: "#4f7dff", transparent: true, depthWrite: false }), 96); stage.add(h); return h; });

  // ================= where everything goes
  const zero = { x: 0, y: 0, z: 0.2, s: 0.72, rx: 0, ry: 0, rz: 0 };
  const FAR = 3.1, OPEN = { 3: { x: 1.52, y: -1.32, z: 0.95, s: 0.82, rz: 0.1 }, 4: { x: -2.5, y: 4.0, s: 1.5 }, 5: { x: 2.55, y: -2.0, s: 1.5 }, 6: { x: -2.35, y: -4.7, s: 1.7 } };
  const paths = TEAM.map((_, i) => {
    const r1 = oval(i, 1.42, 1.84, 0.55), r2 = { ...oval(i, 1.61, 2.05, 0.55), s: 0.68 }, r3 = { ...oval(i, 1.86, 2.36, 0.55), s: 0.72 }, away = { x: r3.x * FAR, y: 0.55 + (r3.y - 0.55) * FAR }, l = LAND[i], j = JURY[i];
    const keys = [[l - 0.36, { ...r1, z: 10, rx: (hash(i) - 0.5) * 1.6, ry: (hash(i + 3) - 0.5) * 1.6 }], [l, { z: 0.16, rx: 0, ry: 0 }, "fall"], [l + 0.1, { z: 0.36 }, "out"], [l + 0.2, { z: 0.16 }, "fall"], [4.7, {}], [4.92, r2, "out"], [5.76, {}], [6.34, r3]];
    if (i === 2 || i === JASON) { const w = i === 2 ? -1 : 1; keys.push([7.66, {}], [8.13, { x: w * 1.7, y: 0.6, s: 0.68, z: 0.16, rz: w * 0.16, ry: w * 0.42 }], [8.34, { x: w * 0.86, s: 0.86, z: 0.3, rz: 0, ry: 0 }, "fall"], [8.62, { x: w * 1.1, rz: -w * 0.16 }, "out"], [9.05, { x: w * 1.16, rz: 0 }]); }
    else keys.push([7.5, {}], [8.15, away]);
    if (j) {
      const row = { x: (j[0] - 1.5) * 1.07, y: j[0] % 3 ? -1.3 : -1.2, s: 0.51, z: 0.4, rz: 0 };
      if (i === 4 || i === 6) keys.push([j[1] - 0.45, { x: (j[0] - 1.5) * 1.07, y: -7 }]); else keys.push([j[1] - 0.42, {}]);
      keys.push([j[1], row]);
    }
    if (i === JASON) keys.push([13.17, {}], [13.64, { x: 0, y: 0.72, z: 1.15, s: 1.2, rz: 2 * PI }], [13.641, { rz: 0 }], [14.72, {}], [15.3, { ry: PI }], [17.42, {}]);
    else if (j) keys.push([14.7, {}], [15.25, { y: -8 }], [17.4, { x: away.x, y: away.y }]);
    else keys.push([17.4, {}]);
    const q = oval(i, 1.88, 2.36, 0.5); keys.push([18.15, { ...q, s: 0.58, z: 0.3, ry: i === JASON ? 2 * PI : 0 }], [18.59, {}], [19.05, { x: q.x * 3, y: 0.5 + (q.y - 0.5) * 3 }, "out"]);
    if (i === JASON) keys.push([22.35, { x: 5, y: 1.2, z: 1.75, s: 1.22, ry: PI - 0.9, rz: 0.4 }, "line"], [23.0, { x: 0, ry: PI, rz: 0 }, "out"], [24.95, {}], [25.32, { x: 5.4, rz: -0.3 }]);
    return track(zero, keys);
  });
  const boss = track({ ...zero, y: 0.55, s: 0.85 }, [[4.34, { z: 13, rx: 0.5 }], [4.7, { z: 0.4, rx: 0 }, "fall"], [4.82, { z: 0.62 }, "out"], [4.94, { z: 0.4 }, "fall"], [5.76, {}], [6.32, { y: 7.5, z: 2.2 }], [19.08, { x: -6.91, y: -0.92, z: 1.35, s: 1.1, rz: 2 * PI }, "line"], [19.66, { x: 0, rz: 0 }, "roll"], [25.3, {}], [25.5, { y: -1.2 }], [25.8, { y: -0.06 }, "fall"], [25.95, { y: -0.3 }, "out"], [26.34, { y: -9 }, "fall"]]);
  const sheet = track({ x: 0, y: 0, z: 0.55, s: 1, rz: -1.6 * RAD, ry: 5 * RAD, flip: PI, full: 0 }, [[0, {}], [2.95, { rz: -0.6 * RAD, ry: 1 * RAD }, "line"], [3.32, { y: 14, rz: 0.12 }, "fall"], [10.2, { x: 1.2, y: 9, z: 1.2, s: 0.5, rz: -0.4, ry: 0, flip: 0 }, "line"], [10.74, { x: 0, y: 1.28, z: 0.2, rz: 0 }, "out"], [17.42, {}], [18.15, { y: 0.5, s: 0.36 }], [18.95, {}], [19.6, { y: 1.28, s: 0.5 }], [25.95, {}], [26.36, { full: 1, s: 1 }], [26.42, {}], [26.8, { x: 0, y: 0, z: 0.55, rz: -1.6 * RAD, ry: 5 * RAD, flip: PI, full: 0 }]]);
  const lens = track({ D: 21.8, p: 9, w: -5, x: 0, y: 0.62, z: 0.55, r: 0.05 }, [[0, {}], [2.6, { D: 20.6, w: 2 }], [2.95, { D: 20.5 }, "line"], [3.5, { D: 21, p: 15, w: 5, y: 0.55, z: 0.2 }], [4.7, { D: 20, w: 0 }, "line"], [4.86, { D: 20.5 }, "out"], [5.7, { D: 20.2, w: -2 }, "line"], [6.4, { D: 24, p: 12, w: -4 }], [7.6, { D: 23.4, w: 2 }, "line"], [8.3, { D: 16.6, p: 16, w: 4, y: 0.5 }], [8.95, { D: 16.9, w: 2 }, "out"], [9.9, { D: 20.4, p: 13, w: -3, y: 0.62 }], [11.8, { D: 19.6, w: 3 }, "line"], [13.1, { D: 19.2, w: 1 }, "line"], [13.7, { D: 18.9, p: 11, w: -3, y: 0.5, z: 0.6 }], [14.7, { D: 18.6, w: -4 }, "line"], [15.45, { D: 12.9, p: 8, w: 4, y: 0.72, z: 1.2, r: 0.13 }], [17.35, { D: 12.1, w: -3 }, "line"], [18.15, { D: 22.4, p: 13, w: -4, y: 0.55, z: 0.3, r: 0.05 }], [19.0, { D: 21.8, w: 0 }, "line"], [19.7, { D: 20, p: 12, w: 3 }], [20.5, { D: 19.7, w: 1 }, "line"], [21.42, { D: 19.4, w: -2 }], [22.3, { D: 19.2, w: -3 }, "line"], [23.1, { D: 16.4, w: 3, y: 0.85, z: 0.9 }], [24.9, { D: 15.6, w: -2 }, "line"], [25.75, { D: 19.6, p: 11, w: 0, y: 0.62, z: 0.55 }], [26.36, { D: 21.8, p: 9, w: -5 }]]);

  const wide = at(7.66, lens).D;
  const Q0 = new T.Quaternion(), Q1 = new T.Quaternion(), eu = new T.Euler(), n = new T.Vector3(), rt = new T.Vector3(), up = new T.Vector3(), eye = new T.Vector3(), P = new T.Vector3(), basis = new T.Matrix4();

  return (now, view) => {
    const t = now < 0 || now >= END ? 0 : now; // the last moments are the first: the loop has no seam
    const live = prog(t, 0, 0.4) * (1 - prog(t, 26, 26.4)), bob = (i, s = 0.03) => Math.sin(t * 1.9 + i * 1.7) * s * live;
    const f30 = t * 30 + 0.5, part = (f30 - Math.floor(f30) + 0.37) % 1; // which part of the frame's exposure this is
    const opening = t < 3.33 || t >= 26.4;

    // ================= camera
    const c = at(t, lens);
    // the clash: the camera stays wide while the two draw back, goes in with them, and is on its old way again by 9.44
    if (t > 7.66 && t < 8.34) c.D = tr(t, [[7.66, wide], [8.13, 21.6], [8.34, 17.32, "fall"]]); else if (t >= 8.34 && t < 9.44) c.D += tr(t, [[8.34, 17.32 - at(8.34, lens).D], [8.62, 1.35, "out"], [9.12, 1.35], [9.44, 0]]);
    const ya = c.w * RAD, pa = c.p * RAD, jolt = ringing(t, 4.7, 0.05, 9, 13) + ringing(t, 8.34, 0.07, 10, 13) + ringing(t, 13.64, 0.04, 9, 14) + ringing(t, 21.42, 0.035, 10, 14);
    n.set(Math.sin(ya) * Math.cos(pa), -Math.sin(pa), Math.cos(ya) * Math.cos(pa)); rt.set(0, 1, 0).cross(n).normalize(); up.crossVectors(n, rt);
    P.set(c.x, c.y + jolt, c.z); eye.copy(P).addScaledVector(n, c.D);
    view.focus.copy(P).applyMatrix4(M); view.cam.position.copy(eye).applyMatrix4(M); view.cam.up.set(0, 0, 1); view.cam.lookAt(view.focus);
    view.sx = 0.5 - U; view.sy = 0.5 - V; view.lens = c.r; view.fog.near = c.D + 14; view.fog.far = c.D + 60;

    // ================= the card
    {
      const s = at(t, sheet); card.visible = s.y < 13 && !(t > 3.32 && t < 10.2); turn.rotation.y = s.flip;
      const d = CH / (down * 1.03); // how near the card has to be to fill the picture
      Q1.setFromRotationMatrix(basis.makeBasis(rt, up, n)); Q0.setFromEuler(eu.set(0, s.ry + bob(3, 0.02), s.rz)); card.quaternion.copy(Q0).slerp(Q1, s.full);
      card.position.set(s.x, s.y, s.z).lerp(eye.addScaledVector(n, -d).addScaledVector(rt, (0.5 - U) * across * d).addScaledVector(up, (V - 0.5) * down * d), s.full);
      card.scale.setScalar(s.s);
      const showPage = Math.cos(s.flip) < 0; page.visible = showPage; face.visible = !showPage;
      const tt = t >= 26.4 ? 0 : t; let last = null;
      typed.forEach((o) => { const f = prog(tt, o.when, o.when + 0.09); o.l.visible = f > 0; o.l.position.z = 0.35 * (1 - out(f)); if (f > 0) last = o; });
      const line = TYPED.findIndex(([, from]) => tt < from - 0.12), soon = line > 0 && tt > TYPED[line - 1][2] + 0.1 ? line : -1;
      if (soon > 0) caret.position.set(LEFT + 0.05, TOP - soon * STEP + 0.21, 0.05); else if (last) caret.position.set(last.right + 0.12, last.y + 0.21, 0.05); else caret.position.set(LEFT + 0.05, TOP + 0.21, 0.05);
      caret.visible = !(t > 26.88 && t < 27.04) && !(t > 0.76 && t < 0.88);
      const shut = E.fall(prog(tt, 2.2, 2.4)); lid.visible = tt > 2.2; lid.position.set(-0.7, -1.35, 0.34 + 3.2 * (1 - shut) + 0.12 * bump(tt, 2.4, 0.12));
      const pale = prog(tt, 2.38, 2.5); postM.color.copy(COBALT).lerp(PALE, pale); post.scale.setScalar(1 - 0.05 * bump(tt, 2.4, 0.2));
    }

    // ================= the seven
    TEAM.forEach((_, i) => {
      const d = discs[i]; let s, sub = "job", lit = 0, heat = 0;
      if (opening && t < LAND[i] - 0.36 || t >= 26.4) {
        const o = OPEN[i], go = t >= 26.4 ? 0 : E.fall(prog(t, 2.92, 3.24));
        s = o ? { ...zero, ...o, x: o.x + Math.sign(o.x) * 5 * go + bob(i, 0.03), y: o.y + bob(i + 2, 0.04), rx: bob(i, 0.05), ry: i === NIKO ? -0.12 + bob(i + 1, 0.12) : 0, blank: i !== NIKO } : { ...zero, show: false };
      } else {
        s = { ...at(t, paths[i]) }; if (t > 8.35 && t < 9.1 && i !== 2 && i !== JASON) s.show = false; // on their way round to the row, not across the clash
        const calm = prog(t, LAND[i] + 0.3, LAND[i] + 0.8); s.x += bob(i, 0.02) * calm; s.y += bob(i + 2, 0.025) * calm;
        s.z += 0.35 * bump(t, 4.7, 0.2);
        const own = THINK[i], think = t > 6 && t < 7.75 ? bump(t, own, 0.42) : 0; heat = 0.55 * think; s.s *= 1 + 0.07 * think;
        if (t > 5.95 && t < 7.62) sub = "dots"; d.dot.forEach((o, j) => (o.position.z = 0.12 + 0.16 * bump(t, own - 0.12 + j * 0.14, 0.3)));
        const j = JURY[i];
        if (j) {
          heat += 0.35 * bump(t, j[1] - 0.05, 0.4); s.z += 0.22 * bump(t, j[1] - 0.02, 0.22); s.rx = (s.rx || 0) - 0.16 * bump(t, 10.6, 1.1);
          if (j[2] < 90) { lit = out(prog(t, j[2] - 0.03, j[2] + 0.16)) * (1 - prog(t, 17, 17.2)); if (t > j[2] - 0.03 && t < 17.1) sub = "tick"; s.z += 0.5 * bump(t, j[2] - 0.08, 0.3); s.s *= 1 + 0.08 * bump(t, j[2] - 0.05, 0.3); d.tick.scale.setScalar(0.62 * Math.max(0.01, E.back(prog(t, j[2] - 0.03, j[2] + 0.2)))); }
        }
        if (i === JASON) { if (t > 13.4 && t < 17.6) sub = "wait"; s.rz += ringing(t, 13.64, 0.07, 3.2, 6) + ringing(t, 24.36, -0.03, 4, 8); s.z += 0.9 * bump(t, 14.72, 0.58); s.s *= 1 - 0.05 * bump(t, 13.62, 0.16) - 0.04 * bump(t, 24.34, 0.16); heat += 0.4 * bump(t, 24.34, 0.6); }
        if (t > 17.5 && t < 18.7) s.rz += 0.1 * bump(t, 17.78 + i * 0.05, 0.4);
      }
      place(d, s, part);
      d.job.visible = sub === "job"; d.dots.visible = sub === "dots"; if (d.tick) d.tick.visible = sub === "tick"; if (d === jason) d.wait.visible = sub === "wait";
      d.body.u.lit.value = lit; d.body.u.heat.value = heat; d.ink.color.copy(WHITE).lerp(COBALT, lit); d.ink.emissiveIntensity = 0.34 * (1 - lit);
      const w = prog(t, THINK[i] + 0.06, THINK[i] + 0.72); halos[i].visible = w > 0 && w < 1; if (halos[i].visible) { halos[i].position.set(s.x, s.y, s.z); halos[i].userData.size(s.s * (1 + 0.42 * out(w)), 0.028 * (1 - w) + 0.004); halos[i].material.opacity = 0.9 * (1 - w); }
    });
    // the tick that comes close, stops, goes away; later it lands
    {
      const seen = (t > 15.9 && t < 17) || (t > 24.1 && t < 25.4); tick.visible = seen;
      const a = t < 20 ? { x: tr(t, [[15.92, 2.2], [16.3, 0.3, "out"], [16.56, 0.34], [16.95, 2.4, "fall"]]), y: tr(t, [[15.92, 1], [16.3, -0.02, "out"], [16.56, 0], [16.95, 1.1, "fall"]]), z: tr(t, [[15.92, 1], [16.3, 0.5, "out"], [16.95, 1]]) } : { x: tr(t, [[24.12, 1.6], [24.36, 0]]), y: tr(t, [[24.12, 0.8], [24.36, 0]]), z: tr(t, [[24.12, 1.7], [24.36, 0.06, "fall"]]) };
      tick.position.set(a.x, -0.2 + a.y, 0.14 + a.z); tick.scale.setScalar(0.62 * (1 + 0.35 * bump(t, 24.36, 0.24))); tick.rotation.z = t < 20 ? ringing(t, 16.3, 0.18, 4, 7) - 0.12 : 0;
    }

    // ================= the human
    {
      const s = { ...at(t, boss), show: (t > 4.34 && t < 6.32) || (t > 19.08 && t < 26.36) };
      s.rz += ringing(t, 19.62, -0.1, 2.4, 5) + 0.15 * Math.sin(prog(t, 20.53, 20.9) * 4 * PI) * (1 - prog(t, 20.7, 20.95)); s.y += bob(4, 0.02) * (t > 20 ? 1 : 0); s.s *= 1 - 0.05 * bump(t, 4.69, 0.16) + 0.03 * bump(t, 25.78, 0.2);
      place(human, s, part); human.body.u.heat.value = 0.15 * bump(t, 25.78, 0.3);
    }

    // ================= counting to seven
    {
      const c0 = LAND.filter((l) => t >= l).length; count.visible = c0 > 0 && t < 4.69;
      digits.forEach((d, i) => { d.visible = i === c0 - 1; if (d.visible) d.scale.setScalar(1 + 0.2 * bump(t, LAND[i], 0.14)); });
      ais.visible = c0 === 7; ais.scale.setScalar(Math.max(0.01, E.back(prog(t, 4.08, 4.3))));
    }

    // ================= the clash
    {
      const a = prog(t, 8.34, 8.8), b = prog(t, 8.38, 9.1); spark.visible = a > 0 && a < 1; wave.visible = b > 0 && b < 1;
      if (spark.visible) spark.userData.size(0.1 + 1.25 * out(a), 0.075 * (1 - a) + 0.002); if (wave.visible) wave.userData.size(0.1 + 2.3 * out(b), 0.03 * (1 - b) + 0.002);
      spark.position.set(0, 0.6, 0.62); wave.position.set(0, 0.6, 0.5);
    }

    // ================= the gate
    {
      const shut = tr(t, [[20.86, 0], [21.42, 1, "fall"], [21.5, 0.985, "out"], [21.58, 1, "fall"], [25.86, 1], [26.18, 0]]); 
      wings.forEach((w) => { w.g.visible = shut > 0.001; w.g.position.set(w.side * lerp(4.9, 0.82, shut), 1.28, 0.75); w.cast.castShadow = part < 0.25; });
      const lock = E.back(prog(t, 21.46, 21.58)), drop = prog(t, 25.84, 26.2); latch.visible = t > 21.46 && t < 26.2;
      latch.position.set(lerp(-1.6, 0, lock), 1.28 - 7 * drop * drop, 1.02 + 0.6 * bump(t, 25.82, 0.4)); latch.rotation.z = -2.2 * drop; latch.scale.setScalar(Math.max(0.01, prog(t, 21.44, 21.5)));
    }
  };
};
