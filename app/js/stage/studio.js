/* The DMC miniature. Apply the same finishes at every detail level, including levels first seen on zoom.
   Stylized finishes use the same palette on every streamed mesh. */
import { REDUCE } from '../lib/util.js';
import { T, sunFall } from './core.js';
import { ctex } from './materials.js';
import { cast, field, flowMap, glassLight, ink, ribbons, routeField } from './studio-art.js';
import { spacing, tiles } from './studio-routes.js';

const studioHues = {
  Michael: '#273961',
  Tommy: '#2570ff',
  CJ: '#ff5c52',
  Niko: '#00bddd',
  Franklin: '#ffbd17',
  Jason: '#f56cb1',
  Trevor: '#13aa50',
  You: '#8951eb',
};

// Ceramic suits share one finish. A visor is opaque under its clear coat, so it
// stays saturated over the white face. Put the reflections in the mesh's bind
// coordinates: they follow the head through every bone pose and expression.
function studioCrew(o, id) {
  const src = o.material;
  if (!src || !/^(BodyColor|Visor|VisorRim)$/i.test(src.name)) return null;
  const F = T.TSL,
    lens = /^Visor$/i.test(src.name),
    frame = /^VisorRim$/i.test(src.name);
  const m = new T.MeshPhysicalNodeMaterial({
    name: src.name,
    side: src.side,
    color: lens ? studioHues[id] : 0xffffff,
    roughness: lens ? 0.24 : frame ? 0.32 : 0.53,
    metalness: lens ? 0.14 : 0,
    clearcoat: lens ? 0.68 : 0.19,
    clearcoatRoughness: lens ? 0.16 : 0.38,
    envMapIntensity: lens ? 0.52 : 0.8,
  });
  const rim = F.pow(F.float(1).sub(F.normalView.z.clamp(0, 1)), 2.6);
  if (frame) {
    m.colorNode = F.mix(F.color(0x8196be), F.color(0xfcffff), F.smoothstep(-0.63, 0.64, F.normalWorld.y));
    return m;
  }
  if (!lens) {
    // Cool bounce on the turned-away side of the white porcelain. Keep the
    // shoulder highlight soft and the edge clear against the pale floor.
    const sky = F.smoothstep(-0.62, 0.67, F.normalWorld.y);
    const height = F.smoothstep(0, 0.48, F.positionWorld.y);
    const white = F.mix(F.color(0x99b3e2), F.vec3(1), sky.mul(0.68).add(height.mul(0.32)));
    const edge = F.smoothstep(0.08, 0.87, rim).mul(sky);
    m.colorNode = F.mix(white, F.color(0xa6badb), edge.mul(0.88));
    // and a little more of the white floor's light than furniture gets (lighting.js), less down at the boots: the suits
    // are to read as white from every side
    const bounce = F.float(1).sub(F.normalWorld.y).mul(0.5).mul(height.mul(0.6).add(0.4));
    m.emissiveNode = F.mix(F.color(0x597edb), F.color(0xb2c4de), sky)
      .mul(rim.mul(0.3).add(0.024))
      .add(white.mul(F.vec3(0.19, 0.2, 0.215)).mul(bounce));
    return m;
  }
  if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
  const { min, max } = o.geometry.boundingBox;
  const uv = F.positionGeometry.xy.sub(F.vec2(min.x, min.y)).div(F.vec2(max.x - min.x, max.y - min.y).max(0.0001));
  const tint = F.materialColor.rgb,
    y = uv.y,
    x = uv.x;
  const band = F.smoothstep(0.58, 0.72, y.add(x.mul(0.16)).sub(F.normalView.x.mul(0.045)));
  const spot = uv.sub(F.vec2(0.33, 0.742)).mul(F.vec2(5.2, 9.8)).length();
  const glint = F.float(1).sub(F.smoothstep(0.54, 1.1, spot));
  const foot = F.float(1).sub(F.smoothstep(0.0, 0.19, y));
  m.colorNode = tint.mul(y.mul(0.76).add(0.22));
  m.emissiveNode = tint
    .mul(y.mul(0.46).add(0.21))
    .add(F.mix(tint, F.vec3(1), 0.35).mul(band.mul(0.56)))
    .add(F.vec3(1.5, 1.72, 1.84).mul(glint))
    .add(F.mix(tint, F.vec3(0.65, 0.87, 1), 0.4).mul(rim.mul(0.3).add(foot.mul(0.42))));
  return m;
}

function finish(model, name) {
  if (!model) {
    if (name === 'felt') return 0x3156e7;
    if (name === 'trim') return 0xd6efff;
    if (name === 'floor') return 0xffffff;
  }
  if (model.startsWith('kit-rug')) return 0x94baf8;
  if (model.startsWith('kit-books')) return 0xccdfff;
  if (model === 'kit-billy' && /Medium/.test(name)) return 0x62b3fc;
  if (model === 'kit-reception' && /Wood/.test(name)) return 0x098bfa;
  if (model === 'executive-office-desk' && /blue/.test(name)) return 0x58bdff;
  if (model === 'bk-fluted-sideboard') {
    if (/recess/i.test(name)) return 0x7495c3;
    if (/lacquer/i.test(name)) return 0xb1cdf4;
    if (/chrome/i.test(name)) return 0x9ab5dc;
  }
  if (model === 'bk-tv-55') return /plane/i.test(name) ? 0x0070f8 : 0x3c89ed;
  if (/apple-imac|mac-studio/.test(model)) {
    if (/second color|logo|black/i.test(name)) return 0x1662ed;
    if (/screen|display/i.test(name)) return 0x839fe0;
  }
  if (model === 'bk-whiteboard' && /metal|aluminum|adjustment/i.test(name)) return 0x5380da;
  if (model === 'bk-notebook' && /pen/i.test(name)) return 0xff8c61;
  if (model === 'bk-notebook' || model === 'bk-calculator') return 0x92bdfa;
  if (/keyboard/.test(model) && /keys|keyboard|mouse/i.test(name)) return 0x93c2ff;
  if (/stand|frame|silver/i.test(name) && /apple-imac|mac-studio/.test(model)) return 0xd6e7ff;
  if (/^bk-(ip-phone|ipad-stand|charger-stand)$/.test(model)) return 0xa0c9ff;
  if (/notebook_mat_2|Buttons_Display/i.test(name)) return 0x729efe;
  return 0xf2f6ff;
}

// The agenda follows the four existing paper notes. Use metres in the board's
// local frame, before instancing, so it never slides when a level is swapped.
function agenda(g, w, h) {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#c3d7f6';
  for (let x = 25; x < w; x += 25) for (let y = 25; y < h; y += 25) g.fillRect(x, y, 2.5, 2.5);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = '#668ce3';
  g.lineWidth = 6;
  g.stroke(
    new window.Path2D(
      'M 245 156 H 590 m -17 -14 l 17 14 -17 14 M 170 218 Q 173 321 252 325 m -14 -16 l 14 16 -18 10 M 386 326 C 470 325 519 370 607 370 m -16 -15 l 16 15 -17 13 M 675 226 V 300 m -14 -16 l 14 16 14 -16',
    ),
  );
  g.strokeStyle = '#a0b6e2';
  g.lineWidth = 8;
  g.stroke(new window.Path2D('M 263 432 H 408 M 263 461 H 374 M 263 490 H 320'));
  for (const [i, colour] of ['#afd5ff', '#6aceee', '#4d73f3'].entries()) {
    g.fillStyle = colour;
    g.beginPath();
    g.roundRect(515 + 36 * i, 461 - 20 * i, 23, 33 + 20 * i, 6);
    g.fill();
  }
}

/* The shelf's books come as one mesh of plain boxes in one colour. Each box gets a shade of its own and its place across the
   spine (-1 to 1), read by the material, and the spines line up to within a centimetre and a half instead of six. */
function dressBooks(geo) {
  const P = geo.attributes.position,
    n = P.count,
    root = Array.from({ length: n }, (_, i) => i),
    top = i => {
      while (root[i] !== i) i = root[i] = root[root[i]];
      return i;
    };
  const at = new Map();
  for (let i = 0; i < n; i++) {
    const k = [P.getX(i), P.getY(i), P.getZ(i)].map(v => v.toFixed(5)).join();
    if (at.has(k)) root[top(i)] = top(at.get(k));
    else at.set(k, i);
  }
  const index = geo.index,
    count = index ? index.count : n,
    corner = i => (index ? index.getX(i) : i);
  for (let i = 0; i < count; i += 3) for (const j of [1, 2]) root[top(corner(i + j))] = top(corner(i));
  const books = new Map();
  for (let i = 0; i < n; i++) {
    const r = top(i),
      b = books.get(r) || { x0: Infinity, x1: -Infinity, z: -Infinity };
    b.x0 = Math.min(b.x0, P.getX(i));
    b.x1 = Math.max(b.x1, P.getX(i));
    b.z = Math.max(b.z, P.getZ(i));
    books.set(r, b);
  }
  const all = [...books.values()].sort((a, b) => a.x0 - b.x0),
    mean = all.reduce((s, b) => s + b.z, 0) / all.length;
  all.forEach((b, i) => {
    b.shade = ((i * 7) % 11) / 10;
  });
  const pos = new Float32Array(n * 3),
    book = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const b = books.get(top(i)),
      z = P.getZ(i);
    pos.set([P.getX(i), P.getY(i), b.z - z < 1e-4 ? mean + (b.z - mean) * 0.25 : z], i * 3);
    book.set([b.shade, ((P.getX(i) - b.x0) / Math.max(1e-6, b.x1 - b.x0)) * 2 - 1], i * 2);
  }
  geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  geo.setAttribute('book', new T.BufferAttribute(book, 2));
}

/* `kept` (stream.js): the finishes this model has already, by what decides them. Its other detail levels then wear the very
   same materials, which is what lets a level be swapped without building a shader. A cut-out keeps its own: its picture
   comes with the level. */
function studioMaterials(root, model = '', kept = null) {
  // A shelf is a narrow box: the sun's shadow there, looked up 2-3 cm off each surface (against acne), leaked light along the
  // back edges and streaked from book to book. Shelf and books are shaded by depth instead (below) and take no live shadow.
  const shelf = model === 'kit-billy',
    books = model.startsWith('kit-books');
  const finishes = new Map();
  function paint(m) {
    if (!m || !m.color || /^BAKED_/i.test(m.name)) return m;
    if (finishes.has(m)) return finishes.get(m);
    const F = T.TSL,
      glass = m.transparent && m.opacity < 0.9,
      key = kept && !m.alphaTest ? [m.name, m.side, glass].join('|') : null;
    if (key !== null && kept.has(key)) {
      finishes.set(m, kept.get(key));
      return kept.get(key);
    }
    const color = glass ? 0x9ec7ff : finish(model, m.name);
    const mat =
      !model && (glass || m.name === 'felt')
        ? studioPane(m.name)
        : new T.MeshStandardNodeMaterial({
            name: m.name,
            side: m.side,
            color,
            roughness: glass ? 0.2 : 0.85,
            metalness: 0,
            transparent: glass,
            depthWrite: !glass,
            opacity: glass ? 0.26 : 1,
          });
    // The printed image on a cutout also supplies its outline. Keep only alpha.
    if (m.alphaTest && m.map) {
      mat.map = m.map;
      mat.alphaTest = m.alphaTest;
      mat.colorNode = F.vec4(F.color(color), F.materialColor.a);
    }
    if (model === 'bk-whiteboard' && m.name === 'Plane.004_Baked') {
      const xy = F.positionGeometry.xy.sub(F.vec2(0, 1.33)).div(F.vec2(1.8, 1.2)).add(0.5);
      mat.map = ctex(900, 600, agenda).tex;
      const design = F.texture(mat.map, xy).rgb;
      mat.colorNode = design;
      mat.emissiveNode = design.mul(0.53);
      mat.roughness = 0.36;
    }
    if (model === 'bk-whiteboard' && /^Paint /.test(m.name)) {
      const paper = [0x47ccef, 0x829cff, 0xffaf79, 0x6b9aff][Number(m.name.match(/[0-9]+/)?.[0] || 0)];
      mat.color.setHex(paper);
      mat.emissive.setHex(paper).multiplyScalar(0.59);
    }
    const y = F.positionWorld.y;
    if (model.startsWith('kit-rug')) {
      mat.colorNode = woven(F, model === 'kit-rug3' ? [0.75, 1.075] : [0.8, 1.15]);
      mat.emissiveNode = mat.colorNode.mul(0.33);
    }
    if (shelf || books) {
      const depth = F.smoothstep(-0.13, 0.07, F.positionGeometry.z);
      if (shelf) mat.colorNode = F.mix(F.color(0x8fa9d6), F.color(color), depth);
      else {
        const book = F.attribute('book', 'vec2');
        const cover = F.mix(F.color(0x5c86e6), F.color(0xa9c8fb), book.x);
        const round = F.float(1).sub(F.smoothstep(0.62, 1, book.y.abs()).mul(0.3));
        mat.colorNode = cover.mul(round).mul(F.mix(F.float(0.62), F.float(1), depth));
        mat.roughness = 0.6;
      }
    }
    if (model === 'kit-reception' && /Wood/.test(m.name)) {
      // The same etched glass as the desk dividers (studioPane), over the counter's smooth body: its vertical slats are
      // hidden in stream.json. Solid, not see-through: right behind it there is only the inside of the counter.
      const core = F.mix(F.color(0x193acd), F.color(0x538df8), F.smoothstep(0.07, 0.345, y));
      const pane = F.mix(core, F.color(0xdcf3ff), F.smoothstep(0.26, 0.565, y));
      const strip = F.float(1).sub(F.smoothstep(0.003, 0.012, y.sub(0.178).abs()));
      mat.colorNode = pane;
      mat.emissiveNode = pane
        .mul(0.19)
        .add(F.vec3(0.72, 0.95, 1.18).mul(strip.mul(0.67)))
        .add(sheen(F).mul(0.2));
      mat.roughness = 0.26;
    }
    if (model === 'bk-tv-55' && /plane/i.test(m.name)) {
      const uv = F.positionGeometry.xy.sub(F.vec2(0, 0.4055)).div(F.vec2(1.2292, 0.711)).add(0.5);
      const offset = uv.sub(0.5).abs().sub(F.vec2(0.451, 0.427));
      const panel = offset.max(0).length();
      const bezel = F.smoothstep(0.025, 0.033, panel);
      mat.map = ctex(768, 432, ribbons).tex;
      const display = F.texture(mat.map, uv).rgb;
      mat.colorNode = F.mix(display.mul(0.12), F.color(0x1d3b88), bezel);
      mat.emissiveNode = display.mul(F.float(1).sub(bezel)).mul(0.9);
      mat.roughness = 0.23;
    }
    if (model === 'bk-fluted-sideboard' && /lacquer/i.test(m.name)) {
      const bevel = F.float(1).sub(F.smoothstep(0.003, 0.013, y.sub(0.785).abs()));
      mat.colorNode = F.mix(F.color(0x8babee), F.color(0xdeeeff), F.smoothstep(0.18, 0.82, y));
      mat.emissiveNode = F.vec3(0.46, 0.8, 1.1).mul(bevel.mul(0.52));
      mat.roughness = 0.32;
    }
    if (!model && m.name === 'trim') {
      const cap = F.smoothstep(2.45, 2.58, y),
        base = F.float(1).sub(F.smoothstep(0.01, 0.17, y));
      mat.colorNode = F.mix(F.color(0xcddeff), F.color(0x4673de), base);
      mat.roughness = 0.21;
      mat.metalness = 0.33;
      mat.emissiveNode = F.vec3(0.57, 0.94, 1.14).mul(cap.mul(0.64).add(0.13)); // 0.13: the floor's light on the frames
    }
    if (model === 'electric-desk') {
      const edge = F.float(1).sub(F.normalWorld.y.abs());
      const band = F.smoothstep(0.47, 0.48, y);
      const white = F.mix(F.color(0xe9f4ff), F.color(0xffffff), F.smoothstep(0.14, 0.36, F.positionGeometry.z.abs()));
      const blue = F.mix(F.color(0x1745cc), F.color(0x8cd8ff), F.smoothstep(0.477, 0.499, y));
      mat.colorNode = F.mix(white, blue, edge.mul(band));
      mat.emissiveNode = F.vec3(0.46, 0.79, 1.1).mul(edge.mul(band).mul(0.28));
      mat.roughness = 0.37;
    }
    Object.assign(mat, casework(model, m.name));
    finishes.set(m, mat);
    if (key !== null) kept.set(key, mat);
    return mat;
  }
  root.traverse(o => {
    if (!o.isMesh || o.userData.keep) return;
    o.material = Array.isArray(o.material) ? o.material.map(paint) : paint(o.material);
    if (books && !o.geometry.attributes.book) dressBooks(o.geometry);
    if (shelf || books) o.userData.unshadowed = true;
  });
}

/* A rug, given half its width and length in metres: a bound edge, a pale line inside it, and rows of loops that run the
   other way in every second panel, as the pile of a carpet tile does. The loops fade out before they are finer than the
   pixels, so the rug keeps still from afar. */
function woven(F, half) {
  const p = F.positionGeometry.xz,
    inward = F.vec2(...half).sub(p.abs()),
    edge = F.min(inward.x, inward.y); // metres from the rim
  const pixel = F.fwidth(p).max(0.00001);
  const panel = p.div(F.vec2(half[0] / 2, half[1] / 3)).floor();
  const turned = panel.x.add(panel.y).mul(0.5).fract().mul(2); // 0 or 1
  const pitch = 0.016;
  const row = F.mix(p.x, p.y, turned).div(pitch).fract().sub(0.5).abs().mul(2);
  const loop = F.mix(p.y, p.x, turned)
    .div(pitch * 1.7)
    .add(F.mix(p.x, p.y, turned).div(pitch).floor().mul(0.5))
    .fract()
    .sub(0.5)
    .abs()
    .mul(2);
  const near = F.float(1).sub(F.smoothstep(pitch * 0.22, pitch * 0.55, F.max(pixel.x, pixel.y)));
  const pile = F.mix(F.color(0x779eee), F.color(0x81a8f3), turned).mul(
    row.mul(row).mul(0.2).add(loop.mul(0.07)).sub(0.1).mul(near).oneMinus(),
  );
  const line = F.float(1).sub(F.smoothstep(0.004, 0.011, edge.sub(0.062).abs()));
  const bound = F.float(1).sub(F.smoothstep(0.016, 0.022, edge));
  return F.mix(F.mix(pile, F.color(0xc1e3ff), line), F.color(0x4a78e2), bound);
}

// A white top's rim, from under it (0) to level with it (1): the work desks' cobalt laminate with its light.
function laminate(F, height) {
  const side = F.float(1).sub(F.normalWorld.y.abs()).mul(F.step(0, height));
  return {
    side,
    blue: F.mix(F.color(0x1745cc), F.color(0x8cd8ff), F.smoothstep(0.1, 0.95, height)),
    light: F.vec3(0.46, 0.79, 1.1).mul(side.mul(0.28)),
  };
}

/* The meeting table, the director's desk and the display cabinets, in the finishes of the desks and the counter around them
   (each had one flat colour over all its parts), and the backs of the screens, the director's like everyone's. A part is
   told by where it lies in the model (its own metres, so nothing slides when a level is swapped), as the parts share a
   material. */
function casework(model, name) {
  const F = T.TSL,
    p = F.positionGeometry,
    flat = F.normalWorld.y.abs();
  if (model === 'modern-white-conference-room-set') {
    // four white panels around a frosted strip, with the two cable lids in it
    const { side, blue, light } = laminate(F, p.y.sub(0.722).div(0.026));
    const x = p.x.abs(),
      z = p.z.abs(),
      off = F.max(x.sub(0.199), z.sub(0.999)); // from the strip's border, less than 0 inside
    const lid = F.step(x, 0.1).mul(F.step(z.sub(0.5).abs(), 0.2));
    const strip = F.mix(F.mix(F.color(0x9fc4ff), F.color(0xdcefff), F.smoothstep(0.1, 1, z)), F.color(0x6f9af2), lid);
    const panel = F.mix(F.color(0xe9f4ff), F.color(0xffffff), F.smoothstep(0, 0.34, off));
    const top = F.mix(panel, strip, F.step(off, 0));
    const leg = F.mix(F.color(0x6f98ec), F.color(0xdfecff), F.smoothstep(0.02, 0.66, p.y));
    const line = F.float(1)
      .sub(F.smoothstep(0.004, 0.013, off.abs()))
      .mul(F.step(0.74, p.y))
      .mul(flat);
    return {
      colorNode: F.mix(F.mix(leg, top, F.step(0.7215, p.y)), blue, side),
      emissiveNode: light.add(F.vec3(0.3, 0.55, 0.8).mul(line.mul(0.5))),
      roughness: 0.37,
    };
  }
  if (model === 'executive-office-desk' && /white|blue/.test(name)) {
    const { side, blue, light } = laminate(F, p.y.sub(0.75).div(0.03));
    const onTop = F.step(0.7495, p.y);
    if (/white/.test(name)) {
      const white = F.mix(F.color(0xe9f4ff), F.color(0xffffff), F.smoothstep(0.1, 0.42, p.x.sub(0.547).abs()));
      return { colorNode: F.mix(white, blue, side), emissiveNode: light, roughness: 0.37 };
    }
    if (/001/.test(name)) {
      const leg = F.mix(F.color(0x2f62e2), F.color(0xb9d8ff), F.smoothstep(0, 0.72, p.y));
      return { colorNode: leg, emissiveNode: leg.mul(0.19), roughness: 0.37 };
    }
    // the low cupboard beside it wears the counter's etched glass, and the end of the desk over it a sky-blue top
    const core = F.mix(F.color(0x193acd), F.color(0x538df8), F.smoothstep(0.09, 0.42, p.y));
    const pane = F.mix(core, F.color(0xdcf3ff), F.smoothstep(0.31, 0.68, p.y));
    const strip = F.float(1).sub(F.smoothstep(0.004, 0.016, p.y.sub(0.22).abs()));
    const box = F.mix(pane, F.color(0xe1efff), flat.mul(F.step(0.3, p.y)));
    return {
      colorNode: F.mix(F.mix(box, F.color(0xc6defd), onTop), blue, side),
      emissiveNode: pane
        .mul(0.19)
        .add(F.vec3(0.72, 0.95, 1.18).mul(strip.mul(0.67)))
        .mul(F.float(1).sub(flat))
        .mul(F.float(1).sub(onTop))
        .add(light),
      roughness: 0.3,
    };
  }
  if (model === 'apple-imac-2024' ? /back silver/i.test(name) : model === 'mac-studio-computer-set' && name === 'body') {
    const flare = F.smoothstep(0.085, 0.155, p.y.sub(0.275).add(p.x.mul(0.27))).mul(0.145);
    return {
      colorNode: F.mix(F.color(0x86b4fd), F.color(0xf3fcff), F.smoothstep(0.065, 0.45, p.y)),
      emissiveNode: F.vec3(0.76, 0.94, 1).mul(flare),
      metalness: 0.22,
      roughness: 0.31,
    };
  }
  if (model === 'bk-display-cabinet') {
    // the panes fill a round-cornered opening; the shell's bevel around it lies at the same depth
    const corner = p.xy.sub(F.vec2(0, 0.94)).abs().sub(F.vec2(0.366, 0.773));
    const opening = corner.max(0).length().add(F.max(corner.x, corner.y).min(0));
    const door = F.step(opening, 0.06).mul(F.step(0.5, F.normalGeometry.z)).mul(F.step(0.186, p.z)).mul(F.step(p.z, 0.1955));
    const shell = F.mix(F.color(0xb4cbf6), F.color(0xf6faff), F.smoothstep(0.08, 1.1, p.y));
    const body = F.mix(F.color(0x3a68e0), shell, F.step(0.0795, p.y));
    const inside = behindGlass(F);
    return {
      colorNode: F.mix(body, inside.mul(0.3), door),
      emissiveNode: F.mix(body.mul(0.09), inside.mul(0.72), door),
      roughnessNode: F.mix(F.float(0.4), F.float(0.2), door),
    };
  }
  return null;
}

/* What shows through the display cabinets' glass doors. The model is solid there, and a see-through door would have the
   cabinet drawn twice and sorted; instead each pixel of the door follows its line of sight into the case until it meets a
   shelf, the back or a side (the model's own measures), and takes the colour of that. A strip of light runs under every
   shelf. The view is orthographic, so the way in is one direction for the whole picture. */
function behindGlass(F) {
  const p = F.positionGeometry,
    n = F.normalWorld,
    sight = F.cameraWorldMatrix.mul(F.vec4(0, 0, -1, 0)).xyz,
    pitch = 0.3353, // from shelf to shelf
    deep = 0.375;
  const across = F.dot(sight, F.vec3(n.z, 0, n.x.negate())),
    down = sight.y.negate().max(0.02),
    inward = F.dot(sight, n).negate().max(0.02);
  const rise = p.y.sub(0.0999).div(pitch).fract().mul(pitch); // over the shelf below
  const toShelf = rise.div(down),
    toBack = F.float(deep).div(inward),
    way = F.step(0, across).mul(2).sub(1),
    toSide = F.float(0.4225).sub(p.x.mul(way)).max(0).div(across.abs().max(0.001));
  const on = (a, b, c) => F.step(a, F.min(b, c));
  const met = F.min(F.min(toShelf, toBack), toSide),
    height = rise.sub(met.mul(down)).div(pitch).clamp(0, 1),
    depth = met.mul(inward).div(deep).clamp(0, 1);
  const back = F.mix(F.color(0x5a90f3), F.color(0xcdefff), F.smoothstep(0, 0.9, height));
  const shelf = F.mix(F.color(0xdcefff), F.color(0x7aa6f6), F.smoothstep(0.05, 1, depth));
  const shade = F.mix(F.float(1), F.float(0.8), on(toSide, toBack, toShelf));
  const seen = F.mix(back.mul(shade), shelf, on(toShelf, toBack, toSide));
  const soft = F.fwidth(p.y).max(0.0005);
  const strip = F.smoothstep(soft.negate(), soft, rise.sub(pitch - 0.02));
  // and the pane itself: a light tint, and a broad and a thin reflection that slide as the view turns
  const slant = p.x.add(p.y.mul(0.5)).add(across.mul(0.4)).div(1.05).fract().sub(0.5).abs();
  const glint = F.float(1)
    .sub(F.smoothstep(0.075, 0.095, slant))
    .add(
      F.float(1)
        .sub(F.smoothstep(0.008, 0.016, slant.sub(0.135).abs()))
        .mul(0.7),
    );
  return F.mix(F.mix(seen, F.vec3(1.05, 1.26, 1.4), strip), F.vec3(0.93, 1.06, 1.18), glint.mul(0.34).add(0.08));
}

// A broad slanted reflection and a thin one beside it, sliding over the glass as the view turns.
function sheen(F) {
  const p = F.positionWorld;
  const stripe = p.x.add(p.z).add(p.y.mul(0.56)).add(F.normalView.x.mul(0.65)).mul(0.27).fract().sub(0.5).abs();
  return F.float(1)
    .sub(F.smoothstep(0.018, 0.108, stripe))
    .add(
      F.float(1)
        .sub(F.smoothstep(0.008, 0.028, stripe.sub(0.143).abs()))
        .mul(0.56),
    );
}

// Broad reflections on the panes and a narrower highlight on the laminated edges.
// The gradient and the ridges are measured in metres so they line up across panes.
function studioPane(name) {
  const F = T.TSL,
    p = F.positionWorld,
    y = p.y,
    divider = name === 'felt',
    outside = name === 'window',
    ribs = name === 'fluted_glass';
  const m = new T.MeshStandardNodeMaterial({ name, side: T.DoubleSide, transparent: true, depthWrite: false, roughness: 0.26 });
  const across = p.x.add(p.z),
    angle = F.normalView.z.abs().clamp(0, 1);
  const edge = F.pow(F.float(1).sub(angle), 3);
  const reflection = sheen(F);
  if (outside) {
    // A tall wash of sky light through the frosted exterior glazing.
    const sky = F.mix(F.color(0x619dff), F.color(0xaff6ff), F.smoothstep(0.83, 1.62, y));
    m.colorNode = F.vec3(0);
    m.emissiveNode = F.mix(sky, F.vec3(1.54, 1.57, 1.61), F.smoothstep(1.07, 2.45, y)).add(reflection.mul(0.22));
    m.opacityNode = F.float(0.88);
  } else if (divider) {
    // Etched upper glass, a blue laminated core and two fine polished edges.
    const lip = F.smoothstep(0.829, 0.85, y),
      x = p.x.div(1.8).add(0.5).fract().sub(0.5).abs().mul(1.8);
    const cap = F.smoothstep(0.87, 0.899, x);
    const strip = F.float(1).sub(F.smoothstep(0.002, 0.01, y.sub(0.57).abs()));
    const core = F.mix(F.color(0x193acd), F.color(0x538df8), F.smoothstep(0.495, 0.687, y));
    const frost = F.smoothstep(0.63, 0.845, y);
    const glass = F.mix(core, F.color(0xd2f6ff), frost);
    m.colorNode = F.mix(glass, F.color(0xd0eaff), cap);
    m.emissiveNode = glass
      .mul(0.19)
      .add(F.vec3(0.72, 0.95, 1.18).mul(lip.add(cap.mul(0.22)).add(strip.mul(0.67))))
      .add(reflection.mul(0.36));
    m.opacityNode = F.float(0.94).sub(frost.mul(0.5)).add(lip.mul(0.43)).add(cap.mul(0.3)).min(1);
  } else {
    const fade = F.smoothstep(0.1, 2.42, y),
      foot = F.float(1).sub(F.smoothstep(0.02, 0.6, y));
    const blue = F.mix(F.color(0x1649db), F.color(0x9ee5ff), fade);
    const top = F.smoothstep(2.51, 2.6, y);
    m.colorNode = blue;
    // The centre stays optically clear. A narrow sandblasted strip along
    // the bottom catches the same moving reflection as the polished rim.
    const satin = F.float(1).sub(F.smoothstep(0.29, 0.36, y));
    const lip = F.float(1).sub(F.smoothstep(0.004, 0.023, y.sub(0.335).abs()));
    const glint = reflection.mul(0.87).add(edge.mul(0.45)).add(top).add(lip.mul(0.78));
    m.emissiveNode = blue.mul(0.33).add(F.vec3(0.84, 1, 1.12).mul(glint));
    m.opacityNode = F.float(0.052)
      .add(edge.mul(0.32))
      .add(foot.mul(0.17))
      .add(reflection.mul(0.138))
      .add(top.mul(0.39))
      .add(satin.mul(0.093))
      .add(lip.mul(0.4))
      .min(0.94);
    if (ribs) {
      const phase = across.mul(83),
        fadeAtDistance = F.float(1).sub(F.smoothstep(1.6, 4.6, F.fwidth(phase)));
      const ridge = phase.sin().mul(fadeAtDistance).mul(0.5).add(0.5);
      const frost = F.float(1).sub(F.smoothstep(0.32, 2.15, y));
      m.opacityNode = frost.mul(ridge.mul(0.15).add(0.074)).add(0.015);
      m.emissiveNode = blue.mul(0.24).add(ridge.mul(ridge).mul(0.42));
    }
  }
  return m;
}

// Diffuse light through broad openings, with soft penumbras at the lintels.
// Project in room space to keep the pools fixed during a pan or orbit.
function daylight(p) {
  const u = p.x.add(p.z.mul(0.63)).add(p.y.mul(0.56));
  const patch = (centre, halfWidth, feather) =>
    T.TSL.float(1).sub(T.TSL.smoothstep(halfWidth - feather, halfWidth + feather, u.sub(centre).abs()));
  return patch(-8.2, 1.16, 0.6)
    .add(patch(-4.44, 0.79, 0.53))
    .add(patch(-1.92, 0.33, 0.29).mul(0.72))
    .add(patch(1.72, 1.48, 0.7))
    .add(patch(4.33, 0.42, 0.4).mul(0.64))
    .add(patch(8.64, 1.63, 0.9))
    .clamp(0, 1);
}

/* What the glass walls do to the sunlight behind them (glassLight in studio-art.js), for the floor and the walls: a function
   that adds the picture to a material and returns the colour to multiply its light by, or null in an office without glass. A
   point on a wall takes the colour of the floor its light would have reached, if that light has been through the glass by
   then (it came through higher up than the point is) and the wall faces the sun. */
function throughGlass(root) {
  const panes = [];
  root.traverse(o => {
    if (o.isMesh && o.material.name === 'glass') panes.push(new T.Box3().setFromObject(o));
  });
  if (!panes.length) return null;
  const fall = [sunFall.x / -sunFall.y, sunFall.z / -sunFall.y],
    light = glassLight(panes, fall);
  const map = new T.DataTexture(light.data, light.width, light.height);
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return (m, wall = false) => {
    const F = T.TSL,
      p = F.positionWorld;
    m.glassLight = map; // freed with the material
    const lands = p.xz.add(F.vec2(...fall).mul(p.y));
    const seen = F.texture(map, lands.sub(F.vec2(light.x, light.z)).div(F.vec2(light.wide, light.deep)));
    const colour = seen.rgb.mul(255 / 128);
    if (!wall) return colour;
    const behind = F.smoothstep(-0.02, 0.04, seen.a.mul(cast.tall).sub(p.y));
    const faces = F.step(F.dot(F.normalWorld, F.vec3(sunFall.x, sunFall.y, sunFall.z)), -0.02);
    return F.mix(F.vec3(1), colour, behind.mul(faces));
  };
}

// What the sun does not reach is lit by the sky and the cobalt around it: the baked shade was a neutral grey, which looked
// like dirt on white. Cooler and a little lighter the deeper it is; the lit floor and walls keep their white.
function skyShade(F, value) {
  return F.mix(F.vec3(0.97, 1.14, 1.5), F.vec3(1), F.smoothstep(0.2, 1, value));
}

function studioWall(map, tint, glass) {
  const F = T.TSL,
    m = new T.MeshBasicNodeMaterial({ map, color: tint });
  const y = F.positionWorld.y;
  const bounce = F.mix(F.vec3(0.72, 0.78, 0.91), F.vec3(0.94, 0.956, 1), F.smoothstep(0.04, 2.9, y));
  const value = F.dot(F.materialColor.rgb, F.vec3(0.2126, 0.7152, 0.0722));
  m.colorNode = bounce.mul(value.min(1.19)).mul(skyShade(F, value)).add(daylight(F.positionWorld).mul(0.13));
  if (glass) m.colorNode = m.colorNode.mul(glass(m, true));
  return m;
}

// Decode the lane once per fragment. Using distance along the actual arc
// lets both ends of a strip turn the corner independently.
function movingStrips(m, uv, base) {
  const F = T.TSL;
  m.flow = ctex(2048, 1536, flowMap).tex;
  m.flow.colorSpace = T.NoColorSpace;
  const field = F.texture(m.flow, uv).rgb;
  const phase = F.dot(field.rg, F.vec2(512 / 257, 2 / 257));
  const lane = field.b.mul(255).sub(128).div(127);
  const t = REDUCE ? F.float(0.165) : F.time.div(12.5).add(0.165);
  const along = phase.sub(t).add(0.5).fract().sub(0.5).abs().mul(spacing);
  const across = F.float(1).sub(lane.abs()).mul(0.16);
  const d = F.vec2(along.sub(0.12).max(0), across).length();
  const warm = F.step(0, lane);
  const ink = F.mix(F.vec3(0.024, 0.12, 1.32), F.vec3(1.55, 0.18, 0.009), warm);
  const core = F.float(1).sub(F.smoothstep(0.021, 0.037, d));
  const rim = F.float(1).sub(F.smoothstep(0.034, 0.048, d));
  const halo = F.float(1).sub(F.smoothstep(0.01, 0.147, d));
  const plate = F.mix(base, F.vec3(0.86, 0.94, 1.14), rim);
  return F.mix(plate, ink, core).add(ink.mul(halo.mul(halo)).mul(0.58));
}

/* The floor's lines, worked out at each pixel from their distance in metres: seams, route wires, the ends of the wires and
   the mint nodes (studio-art.js has their measures, and draws the same floor as a picture for Blender). They were one
   3072 x 2304 picture, 137 texels to a metre, and went soft as soon as you zoomed in on a desk. A line now covers just the
   share of a pixel that lies on it: sharp close up, and without shimmer from afar, where it is thinner than a pixel.
   Returns the floor's colour (white where there is no line) and the light of the nodes. */
function floorLines(m, p, footprint) {
  const F = T.TSL,
    { pitch, columns, rows, radius } = tiles;
  m.routes = new T.DataTexture(routeField(), field.width, field.height);
  m.routes.magFilter = m.routes.minFilter = T.LinearFilter;
  m.routes.needsUpdate = true;
  const near = F.texture(m.routes, p.div(F.vec2(22.4, 16.8)).add(0.5));
  // from the closest corner of the lattice; and the distance to the round-cornered tile this pixel is on
  const corner = p
    .div(pitch)
    .add(F.vec2(columns / 2, rows / 2).add(0.5))
    .fract()
    .sub(0.5)
    .mul(pitch);
  const inner = F.vec2(radius).sub(corner.abs());
  const seam = inner.max(0).length().add(F.max(inner.x, inner.y).min(0)).sub(radius).abs();
  // Every wire runs along the tiles' edges too, so one direction serves both: how far a pixel reaches across the line, seen
  // at a slant or not.
  const across = inner
    .max(0.0001)
    .normalize()
    .mul(F.step(F.vec2(0), corner).mul(2).sub(1));
  const reach = F.vec2(F.dot(F.dFdx(p), across), F.dot(F.dFdy(p), across))
    .length()
    .max(0.0001);
  const line = (d, width) =>
    d
      .add(reach.mul(0.5))
      .min(width / 2)
      .sub(d.sub(reach.mul(0.5)).max(-width / 2))
      .div(reach)
      .clamp(0, 1);
  const soft = footprint.mul(0.75);
  const dot = (d, r) => F.float(r).sub(d).div(soft).add(0.5).clamp(0, 1);

  let art = F.vec3(1);
  const lay = (share, colour) => {
    art = F.mix(art, typeof colour === 'string' ? F.color(colour) : colour, share);
  };
  const inside = F.step(p.x.abs(), (columns * pitch) / 2 + 0.02).mul(F.step(p.y.abs(), (rows * pitch) / 2 + 0.02));
  for (const [width, colour] of ink.seam) lay(line(seam, width).mul(inside), colour);
  const away = F.float(1).sub(F.smoothstep(0.1, 0.4, near.a)); // no wire around: the way to one means nothing
  const wire = near.rg
    .mul(255 / 127)
    .sub(128 / 127)
    .mul(field.reach)
    .length()
    .add(away.mul(0.2));
  for (const [width, colour] of ink.wire) lay(line(wire, width), colour);
  const end = F.float(1).sub(near.b).mul(field.end),
    ending = F.smoothstep(0, 0.1, near.b);
  for (const [r, colour] of ink.end) lay(dot(end, r).mul(ending), colour);

  const node = F.smoothstep(0.6, 0.9, near.a),
    centre = corner.length(),
    { outer, shade, ring, mint, fall, stops, spot, shine } = ink.node;
  const dx = fall[1][0] - fall[0][0],
    dz = fall[1][1] - fall[0][1];
  const t = F.dot(corner.sub(F.vec2(...fall[0])), F.vec2(dx, dz)).div(dx * dx + dz * dz);
  const glass = F.mix(
    F.mix(F.color(stops[0][1]), F.color(stops[1][1]), t.div(stops[1][0]).clamp(0, 1)),
    F.color(stops[2][1]),
    t
      .sub(stops[1][0])
      .div(1 - stops[1][0])
      .clamp(0, 1),
  );
  lay(dot(corner.sub(F.vec2(...shade)).length(), outer[0]).mul(node), outer[1]);
  lay(dot(centre, ring[0]).mul(node), ring[1]);
  lay(dot(centre, mint).mul(node), glass);
  lay(dot(corner.sub(F.vec2(...shine)).length(), spot[0]).mul(node), spot[1]);
  const fallOff = size => F.exp(centre.div(size).pow2().negate());
  return { art, lamp: fallOff(0.057).mul(0.7).add(fallOff(0.115).mul(0.3)).mul(node) };
}

// White ceramic with fine stippling and the recessed route pattern.
function studioFloor(m, glass) {
  const F = T.TSL,
    p = F.positionWorld.xz,
    pixel = F.fwidth(p).max(0.0001);
  const footprint = F.max(pixel.x, pixel.y);
  const stroke = (v, width) =>
    F.float(1)
      .sub(F.smoothstep(0, footprint.mul(0.62).add(width), v.abs()))
      .mul(
        F.float(width * 1.55)
          .div(footprint)
          .min(1),
      );
  const dots = p.div(0.1375).fract().sub(0.5).length().mul(0.1375);
  const stipple = stroke(dots, 0.007).mul(F.float(1).sub(F.smoothstep(0.011, 0.042, footprint)));
  // Use just the luminance of the baked skylight. The highest values stay under
  // the glow threshold, and a little reflected light falls into the penumbra.
  const value = F.dot(F.materialEmissive.rgb, F.vec3(0.2126, 0.7152, 0.0722));
  const stripe = daylight(F.positionWorld);
  const light = F.mix(F.vec3(0.796, 0.821, 0.882), F.vec3(1.135, 1.158, 1.19), stripe)
    .mul(value.min(1.19))
    .mul(skyShade(F, value));
  const detail = F.vec3(1).sub(stipple.mul(0.195));
  // The conductors are recessed artwork, never extra coplanar meshes.
  const { art, lamp } = floorLines(m, p, footprint);
  const base = light
    .mul(art)
    .mul(detail)
    .mul(glass ? glass(m) : 1);
  m.emissiveNode = base;
  if (!REDUCE) {
    // Mint contacts keep their independent 2.5 second pulse.
    const phase = F.time.mul((2 * Math.PI) / 2.5).sub(F.dot(p, F.vec2(0.87, 1.19)));
    const pulse = F.smoothstep(-0.45, 0.92, F.sin(phase));
    const dim = lamp.mul(lamp.mul(0.56).add(pulse.mul(0.42)));
    const glow = F.vec3(56 / 255, 1, 207 / 255)
      .mul(lamp)
      .mul(pulse)
      .mul(lamp.mul(1.9).add(0.84));
    m.emissiveNode = base.mul(F.float(1).sub(dim)).add(glow);
  }
  m.emissiveNode = movingStrips(m, p.div(F.vec2(22.4, -16.8)).add(0.5), m.emissiveNode);
  m.metalness = 0;
  m.roughnessNode = F.float(0.54);
}

// One instanced inset under the six existing worktops. Its bevel sits within
// the worktop outline and is independent of the editable standing anchors.
function deskLaminates(root, desks) {
  if (!desks.length) return;
  const F = T.TSL;
  const g = new T.RoundedBoxGeometry(1.756, 0.15, 0.738, 3, 0.073);
  g.scale(1, 0.064 / 0.15, 1);
  const mat = new T.MeshStandardNodeMaterial({ color: 0x3965ed, roughness: 0.24, metalness: 0.13 });
  const p = F.positionGeometry;
  const glow = F.float(1).sub(F.smoothstep(0.001, 0.006, p.y.add(0.008).abs()));
  const foot = F.float(1).sub(F.smoothstep(-0.026, -0.018, p.y));
  const core = F.mix(F.color(0x1235c7), F.color(0x70c4ff), F.smoothstep(-0.012, 0.032, p.y));
  mat.colorNode = F.mix(core, F.color(0xd2e7ff), foot);
  mat.emissiveNode = core.mul(0.16).add(F.vec3(0.57, 0.85, 1.2).mul(glow.mul(0.59)));
  const inset = new T.InstancedMesh(g, mat, desks.length);
  inset.name = 'Desk | Acrylic';
  inset.userData.noNav = true;
  inset.receiveShadow = true;
  const matrix = new T.Matrix4();
  desks.forEach(({ min, max }, i) => {
    matrix.makeTranslation((min[0] + max[0]) / 2, max[1] - 0.054, (min[2] + max[2]) / 2);
    inset.setMatrixAt(i, matrix);
  });
  root.add(inset);
}

// A bevelled plinth and its soft contact shadow. They lie below the walking plane and never set navigation or framing.
function studioBase(root, boxes) {
  deskLaminates(
    root,
    boxes.filter(b => b.model === 'electric-desk'),
  );
  const floor = root.getObjectByName('BAKED_Floor');
  if (!floor) return;
  const bounds = new T.Box3().setFromObject(floor),
    c = bounds.getCenter(new T.Vector3()),
    s = bounds.getSize(new T.Vector3());
  const add = (g, m, h) => {
    const o = new T.Mesh(g, m);
    o.position.copy(c);
    o.position.y += h;
    o.userData.noNav = true;
    root.add(o);
    return o;
  };
  const slab = (margin, h, y, color, glow) =>
    add(
      new T.RoundedBoxGeometry(s.x + 2 * margin, h, s.z + 2 * margin, 3, h * 0.46),
      new T.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.12, emissive: color, emissiveIntensity: glow }),
      y,
    );
  slab(0.12, 0.26, -0.32, 0x6d99e7, 0.03);
  slab(0.095, 0.045, -0.186, 0x68e1ff, 1.8);
  slab(0.11, 0.16, -0.09, 0xf6faff, 0.1);
  const F = T.TSL,
    m = new T.MeshBasicNodeMaterial({ color: 0x576276, transparent: true, depthWrite: false });
  const reach = F.uv()
    .sub(0.5)
    .mul(F.vec2(s.x + 6, s.z + 6))
    .sub(F.vec2(0.17, 0.1))
    .abs()
    .sub(F.vec2(s.x * 0.5 - 0.12, s.z * 0.5 - 0.12))
    .max(0)
    .length();
  m.opacityNode = F.exp(reach.mul(-1.9)).mul(0.4);
  const shadow = add(new T.PlaneGeometry(s.x + 6, s.z + 6).rotateX(-Math.PI / 2), m, -0.46);
  shadow.renderOrder = -1;
}

export { studioMaterials, studioCrew, studioHues, studioFloor, studioWall, studioBase, throughGlass };
