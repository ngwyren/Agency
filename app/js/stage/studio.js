/* The DMC miniature. Apply the same finishes at every detail level, including levels first seen on zoom.
   Stylized finishes use the same palette on every streamed mesh. */
import { REDUCE, clamp } from '../lib/util.js';
import { G, T, fill, finer, sun, sunFall } from './core.js';
import { freshness, turned } from './fresh.js';
import { studioEnv } from './lighting.js';
import { ctex } from './materials.js';
import { board, boardField, cast, field, flowMap, glassLight, ink, ribbons, routeField } from './studio-art.js';
import { spacing, tiles } from './studio-routes.js';

// how far a value changes over one pixel of the picture
const pixelOf = v => T.TSL.fwidth(v).mul(finer);
/* A fine line of light: full within `core` metres of its middle, gone at `edge`. From afar, where a pixel is wider than that, it
   grows to the pixel and dims by as much: at its own width it fell between the pixels and broke into dots. */
function hairline(off, core, edge) {
  const F = T.TSL,
    pixel = pixelOf(off),
    wide = pixel.max(edge),
    full = wide.sub(pixel).min(core);
  return F.smoothstep(full, wide, off.abs())
    .oneMinus()
    .mul(F.float(core + edge).div(full.add(wide)));
}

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

function finish(model, name) {
  if (!model) {
    if (name === 'felt') return 0x3156e7;
    if (name === 'trim') return 0xd6efff;
    if (name === 'floor') return 0xffffff;
  }
  if (model.startsWith('kit-rug')) return 0x94baf8;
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
  if (model === 'bk-mesh-tray' && /folder|tray/.test(name)) return /folder/.test(name) ? 0x7eaaf8 : 0xb7d0fb;
  if (model === 'bk-led-lamp') return 0xa9c8fb;
  if (model === 'bk-notebook' || model === 'bk-calculator') return 0x92bdfa;
  if (/keyboard$/.test(model) && /body|stand silver/i.test(name)) return 0x7fb0f9;
  if (/stand|frame|silver/i.test(name) && /apple-imac|mac-studio/.test(model)) return 0xd6e7ff;
  if (/^bk-(ip-phone|ipad-stand|charger-stand)$/.test(model)) return 0xa0c9ff;
  if (/notebook_mat_2|Buttons_Display/i.test(name)) return 0x729efe;
  return 0xf2f6ff;
}

/* `kept` (stream.js): the finishes this model has already, by what decides them. Its other detail levels then wear the very
   same materials, which is what lets a level be swapped without building a shader. A cut-out keeps its own: its picture
   comes with the level. */
function studioMaterials(root, model = '', kept = null) {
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
    // The iMac's front is a shell 0.4 mm thick, thinner still in the far levels: with both of its skins drawn from both
    // sides, the inside of the back one came through in blotches
    const shell = model === 'apple-imac-2024' && /^glass/i.test(m.name);
    const mat =
      !model && (glass || m.name === 'felt')
        ? studioPane(m.name)
        : new T.MeshStandardNodeMaterial({
            name: m.name,
            side: shell ? T.FrontSide : m.side,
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
    const y = F.positionWorld.y;
    if (model.startsWith('kit-rug')) {
      mat.colorNode = woven(F, model === 'kit-rug3' ? [0.75, 1.075] : [0.8, 1.15]);
      mat.emissiveNode = mat.colorNode.mul(0.33);
    }
    if (model === 'kit-reception' && /Wood/.test(m.name)) {
      // The same etched glass as the desk dividers (studioPane), over the counter's smooth body: its vertical slats are
      // hidden in stream.json. Solid, not see-through: right behind it there is only the inside of the counter.
      const core = F.mix(F.color(0x193acd), F.color(0x538df8), F.smoothstep(0.07, 0.345, y));
      const pane = F.mix(core, F.color(0xdcf3ff), F.smoothstep(0.26, 0.565, y));
      const strip = hairline(y.sub(0.178), 0.003, 0.012);
      mat.colorNode = pane;
      mat.emissiveNode = pane
        .mul(0.19)
        .add(F.vec3(0.72, 0.95, 1.18).mul(strip.mul(0.67)))
        .add(sheen(F).mul(0.2))
        .add(F.vec3(0, 0.02, 0.1).mul(F.smoothstep(0.26, 0.565, y))); // its pale upper half, blue in the shade too
      mat.roughness = 0.26;
    }
    if (model === 'bk-tv-55' && /plane/i.test(m.name)) {
      const uv = F.positionGeometry.xy.sub(F.vec2(0, 0.4055)).div(F.vec2(1.2292, 0.711)).add(0.5);
      const offset = uv.sub(0.5).abs().sub(F.vec2(0.451, 0.427));
      const panel = offset.max(0).length();
      const bezel = F.smoothstep(0.025, 0.033, panel);
      G.tvTex = ctex(768, 432, ribbons); // painted over with the meeting while there is one (tv.js)
      mat.map = G.tvTex.tex;
      const now = F.texture(mat.map, uv),
        was = F.texture(mat.map, uv),
        display = now.rgb;
      mat.freshNode = freshness(now, was);
      mat.fresh = 0;
      G.tvShow = t => {
        was.value = now.value;
        mat.map = now.value = t.tex;
        turned(mat);
      };
      mat.colorNode = F.mix(display.mul(0.12), F.color(0x1d3b88), bezel);
      mat.emissiveNode = display.mul(F.float(1).sub(bezel)).mul(0.9);
      mat.roughness = 0.23;
    }
    if (model === 'bk-fluted-sideboard' && /lacquer/i.test(m.name)) {
      const bevel = hairline(y.sub(0.785), 0.003, 0.013);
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
      // the legs are blue towards the floor, like the meeting table's: white ones were lost on it
      const leg = F.mix(F.color(0x87abf2), F.color(0xe6f1ff), F.smoothstep(0.02, 0.6, F.positionGeometry.y));
      mat.colorNode = F.mix(leg, F.mix(white, blue, edge), band);
      mat.emissiveNode = F.vec3(0.46, 0.79, 1.1).mul(edge.mul(band).mul(0.28));
      mat.roughness = 0.37;
    }
    Object.assign(mat, casework(model, m.name) || boardPart(model, m.name) || deskThing(model, m.name));
    finishes.set(m, mat);
    if (key !== null) kept.set(key, mat);
    return mat;
  }
  root.traverse(o => {
    if (!o.isMesh || o.userData.keep) return;
    o.material = Array.isArray(o.material) ? o.material.map(paint) : paint(o.material);
  });
}

/* A rug, given half its width and length in metres: a bound edge, a pale line inside it, and rows of loops that run the
   other way in every second panel, as the pile of a carpet tile does. The loops fade out before they are finer than the
   pixels, so the rug keeps still from afar. */
function woven(F, half) {
  const p = F.positionGeometry.xz,
    inward = F.vec2(...half).sub(p.abs()),
    edge = F.min(inward.x, inward.y); // metres from the rim
  const pixel = pixelOf(p).max(0.00001);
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

/* The meeting table and the director's desk, in the finishes of the desks and the counter around them (each had one flat
   colour over all its parts), and the backs of the screens, the director's like everyone's. A part is told by where it lies
   in the model (its own metres, so nothing slides when a level is swapped), as the parts share a material. */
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
    // a sky-blue border on the top: white on a white floor, the far edges of the table were lost
    const rim = F.float(1).sub(F.smoothstep(0.012, 0.02, F.min(F.float(0.8).sub(x), F.float(1.6).sub(z))));
    const edged = F.mix(top, F.color(0x9cc3ff), rim);
    return {
      colorNode: F.mix(F.mix(leg, edged, F.step(0.7215, p.y)), blue, side),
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
    const strip = hairline(p.y.sub(0.22), 0.004, 0.016);
    // the cupboard's top is a table top too, in the corner of the room: a sky-blue rim, and the walls' shade along two sides
    const wall = F.min(p.x.add(1.013), p.z.add(1.375)),
      inward = F.min(wall, F.min(F.float(0.931).sub(p.x), F.float(-0.809).sub(p.z)));
    const lid = F.mix(F.color(0xe3f0ff), F.color(0xffffff), F.smoothstep(0.02, 0.24, p.z.add(1.092).abs())).mul(
      F.exp(wall.max(0).div(-0.09)).mul(0.2).oneMinus(),
    );
    const rim = within(F.float(0.016).sub(inward).negate(), blur(p.xz));
    // (the open bay's bottom board: in the blue of the cupboard's foot it was a hard patch on a white floor)
    const board = F.mix(F.color(0x8db3f8), F.color(0xbfd6fd), F.smoothstep(-0.52, -1, p.x));
    const box = F.mix(pane, F.mix(board, F.mix(lid, F.color(0x9cc3ff), rim), F.step(0.3, p.y)), flat);
    const end = F.mix(F.color(0xbdd8fd), F.color(0xd9e9ff), F.smoothstep(0.04, 0.28, p.z.add(1.1).abs()));
    return {
      colorNode: F.mix(F.mix(box, end, onTop), blue, side),
      emissiveNode: pane
        .mul(0.19)
        .add(F.vec3(0.72, 0.95, 1.18).mul(strip.mul(0.67)))
        .mul(F.float(1).sub(flat))
        .mul(F.float(1).sub(onTop))
        .add(light),
      roughness: 0.3,
    };
  }
  if (model === 'bk-fluted-sideboard' && /porcelain/i.test(name)) {
    // the cabinet's top, like the tables around it
    const { side, blue, light } = laminate(F, p.y.sub(0.828).div(0.032));
    const white = F.mix(F.color(0xe3f0ff), F.color(0xffffff), F.smoothstep(0.05, 0.18, p.z.abs()));
    return { colorNode: F.mix(white, blue, side), emissiveNode: light, roughness: 0.37 };
  }
  if (model === 'kit-reception' && /Black/.test(name)) {
    // the desktop behind the counter: the work desks' top, white at its edges
    const { side, blue, light } = laminate(F, p.y.sub(0.72).div(0.03));
    const white = F.mix(F.color(0xe3f0ff), F.color(0xffffff), F.smoothstep(0.1, 0.34, p.z.add(0.024).abs()));
    return { colorNode: F.mix(white, blue, side), emissiveNode: light, roughness: 0.37 };
  }
  if (model === 'apple-imac-2024' ? /back silver/i.test(name) : model === 'mac-studio-computer-set' && name === 'body') {
    const flare = F.smoothstep(0.085, 0.155, p.y.sub(0.275).add(p.x.mul(0.27))).mul(0.145);
    return {
      colorNode: F.mix(F.color(0x86b4fd), F.color(0xf3fcff), F.smoothstep(0.065, 0.45, p.y)),
      // the last part keeps the back sky blue in its own shade, where the bare metal read as grey
      emissiveNode: F.vec3(0.76, 0.94, 1)
        .mul(flare)
        .add(F.vec3(0, 0.03, 0.12)),
      metalness: 0.22,
      roughness: 0.31,
    };
  }
  return null;
}

// Shapes drawn at the pixel, in metres: how soft an edge has to be there, how much of the pixel is inside, and a rounded box.
function blur(q) {
  const pixel = pixelOf(q);
  return T.TSL.max(pixel.x, pixel.y).mul(0.6).max(0.00002);
}
const within = (outside, soft) => T.TSL.smoothstep(soft.negate(), soft, outside).oneMinus();
function box(q, x, y, w, h, r) {
  const F = T.TSL,
    o = q
      .sub(F.vec2(x, y))
      .abs()
      .sub(F.vec2(w / 2 - r, h / 2 - r));
  return o.max(0).length().add(F.max(o.x, o.y).min(0)).sub(r);
}

/* The whiteboard: its drawing, the four paper notes, the eraser. The drawing was a picture with 500 dots to a metre, soft as
   soon as you zoomed in; now its lines are worked out from how far a pixel lies from them (boardField), sharp at every zoom
   and a fifth of the memory. All in the board's own metres, so nothing slides when a level is swapped. */
function boardPart(model, name) {
  if (model !== 'bk-whiteboard') return null;
  const F = T.TSL,
    p = F.positionGeometry;
  if (name === 'Plane.004_Baked') {
    const { wide, tall, middle, reach } = board,
      q = p.xy.sub(F.vec2(0, middle)),
      soft = blur(q);
    const drawing = new T.DataTexture(boardField(), board.width, board.height);
    drawing.magFilter = drawing.minFilter = T.LinearFilter;
    drawing.needsUpdate = true;
    const near = F.texture(drawing, q.div(F.vec2(wide, tall)).add(0.5));
    const line = (channel, half) => within(channel.oneMinus().mul(reach).sub(half), soft);
    const grid = q.div(0.05).add(0.5).fract().sub(0.5).abs().mul(0.05);
    const dots = within(F.max(grid.x, grid.y).sub(0.0025), soft);
    // three bars, each taller than the one before
    const i = q.x.sub(0.117).div(0.072).floor().clamp(0, 2),
      half = i.mul(0.02).add(0.033);
    const o = F.vec2(q.x.sub(i.mul(0.072).add(0.153)), q.y.add(0.388).sub(half))
      .abs()
      .sub(F.vec2(0.011, half.sub(0.012)));
    const bar = within(o.max(0).length().add(F.max(o.x, o.y).min(0)).sub(0.012), soft);
    const tone = F.mix(F.mix(F.color(0xafd5ff), F.color(0x6aceee), F.step(0.5, i)), F.color(0x4d73f3), F.step(1.5, i));
    const shade = F.mix(F.color(0xffffff), F.color(0xb4caf4), near.b.mul(near.b).mul(0.75)); // under the notes
    const drawn = F.mix(F.mix(shade, F.color(0xc3d7f6), dots), F.color(0x668ce3), line(near.r, 0.006));
    const design = F.mix(
      F.color(0xffffff),
      F.mix(F.mix(drawn, F.color(0xa0b6e2), line(near.g, 0.008)), tone, bar),
      F.step(0, p.z), // the back is a clean board
    );
    return { drawing, colorNode: design, emissiveNode: design.mul(0.53), roughness: 0.36 };
  }
  if (/^Paint /.test(name)) {
    // a note: written lines, a shade towards the lower edge that stands off the board, and a cobalt pin. The model lays it a
    // twentieth of a millimetre off the board, less than the depth of a pixel can tell: now the one, now the other came out
    // on top. So stream.js lifts it by LIFT
    const LIFT = 0.0015;
    const n = Number(name.match(/[0-9]+/)?.[0] || 0),
      [x, y, turn] = board.notes[n],
      [paper, ink] = board.papers[n];
    const o = p.xy.sub(F.vec2(x, y + board.middle)),
      q = F.vec2(F.dot(o, F.vec2(Math.cos(turn), Math.sin(turn))), F.dot(o, F.vec2(-Math.sin(turn), Math.cos(turn))));
    const soft = blur(q),
      lengths = [0.118, 0.134, 0.07];
    const text = lengths
      .map((_, k) => lengths[(k + n) % 3])
      .map((w, k) => within(box(q, w / 2 - 0.068, 0.014 - 0.026 * k, w, 0.008, 0.004), soft))
      .reduce((a, b) => a.add(b));
    const sheet = F.color(paper).mul(F.smoothstep(-0.066, 0.02, q.y).mul(0.14).add(0.86));
    const note = F.mix(F.mix(sheet, F.color(ink), text.mul(0.8)), F.color(0x2450d4), F.step(0.0045 + LIFT, p.z));
    return { colorNode: note, emissiveNode: note.mul(0.59), userData: { lift: LIFT } };
  }
  if (name === 'Plane.016_Baked') return { colorNode: F.mix(F.color(0x3f6fe6), F.color(0xf2f6ff), F.step(0.0085, p.z)) }; // felt, grip
  return null;
}

/* The small things on the desks and the counter's lip. White paper on a white desk was a blank shape, and the tablet a blue
   plate. All of it is worked out at the pixel from where it lies in the model, in metres: no picture is loaded, and what
   is finer than a pixel fades into its average, so nothing flickers from afar. */
function deskThing(model, name) {
  const F = T.TSL,
    p = F.positionGeometry;
  const pile = model === 'paper-piles-pile-5';
  if (pile || (model === 'bk-mesh-tray' && /^(stack_paper|paperA4)/.test(name))) {
    if (name !== 'paper_txt') {
      // sheets on sheets: a line every few of them, and deeper in tone towards the desk
      const pitch = 0.0026,
        near = F.float(1).sub(F.smoothstep(pitch * 0.3, pitch * 0.7, pixelOf(p.y).max(0.00001)));
      const between = p.y.div(pitch).fract().sub(0.5).abs().mul(2).pow2();
      const depth = pile ? F.smoothstep(0, 0.033, p.y) : F.float(0.8);
      return {
        colorNode: F.mix(F.color(0xaac6f5), F.color(0xf8fbff), depth).mul(between.sub(0.33).mul(near).mul(0.17).oneMinus()),
      };
    }
    // the top sheet, printed: a heading, a picture and lines of text; `q` is metres from its middle, along its own sides
    const o = p.xz.sub(F.vec2(-0.0014, -0.0019)),
      q = F.vec2(F.dot(o, F.vec2(0.9949, 0.1004)), F.dot(o, F.vec2(0.1004, -0.9949)));
    const soft = blur(q);
    const pitch = 0.0092,
      row = q.y.div(pitch).floor(),
      wide = row.mul(12.9898).sin().mul(43758.5453).fract().mul(0.05); // how much shorter this line is
    const across = q.y.div(pitch).fract().sub(0.5).abs().mul(pitch);
    const near = F.float(1).sub(F.smoothstep(pitch * 0.25, pitch * 0.6, soft));
    const ink = F.mix(F.float(0.3), within(across.sub(0.0014), soft), near);
    const text = within(F.max(q.x.abs().sub(0.08), q.x.sub(F.float(0.08).sub(wide))), soft)
      .mul(within(q.y.add(0.015).abs().sub(0.11), soft))
      .mul(ink)
      .mul(F.step(0.5, row.div(6).fract().mul(6))); // every sixth line is left out
    const photo = within(box(q, 0.042, 0.055, 0.076, 0.056, 0.004), soft),
      margin = within(box(q, 0.042, 0.055, 0.09, 0.07, 0.004), soft);
    const sky = F.mix(F.color(0x5b8df5), F.color(0xbfe6ff), F.smoothstep(0.03, 0.08, q.y));
    const white = F.color(0xf8fbff);
    const page = F.mix(F.mix(white, F.color(0x7f9fe0), text), white, margin);
    return {
      colorNode: F.mix(F.mix(page, sky, photo), F.color(0x3f6bee), within(box(q, -0.046, 0.121, 0.068, 0.011, 0.003), soft)),
      roughness: 0.6,
    };
  }
  if (model === 'bk-notebook' && /notepad/.test(name)) {
    // the pages between the covers, and an elastic band round them
    const edge = F.step(F.normalGeometry.y.abs(), 0.5).mul(F.step(0.0009, p.y)).mul(F.step(p.y, 0.0095)).mul(F.step(-0.05, p.x));
    const near = F.float(1).sub(F.smoothstep(0.0004, 0.0009, pixelOf(p.y)));
    const pages = F.mix(
      F.color(0xe6f0ff),
      F.color(0xb9d0f8),
      p.y.div(0.0013).fract().sub(0.5).abs().mul(2).pow2().sub(0.33).mul(near).add(0.33),
    );
    const band = within(p.x.sub(0.0415).abs().sub(0.0028), blur(p.xz));
    return { colorNode: F.mix(F.mix(F.color(0x92bdfa), pages, edge), F.color(0x2f5fe4), band), roughness: 0.6 };
  }
  if (/keyboard$/.test(model) && /^(keys|keyboard|mouse)/i.test(name)) {
    // pale caps on the blue plate, each lit as the flat face it is: their corners' normals lean, and left dark smears.
    // Return and escape in cobalt
    if (/mouse/i.test(name)) return { colorNode: F.color(0xdcebff), roughness: 0.34 };
    const [left, right, back, front] = /imac/.test(model) ? [-0.216, 0.103, -0.063, 0.064] : [-0.259, 0.153, -0.059, 0.049];
    const row = p.z.sub(back).div((front - back) / 6);
    const enter = F.step(right - 0.034, p.x)
      .mul(F.step(3, row))
      .mul(F.step(row, 4))
      .mul(/imac/.test(model) ? 1 : 0);
    const escape = F.step(p.x, left + 0.018).mul(F.step(row, 1));
    return { colorNode: F.mix(F.color(0xe4f0ff), F.color(0x3f6bee), F.max(enter, escape)), roughness: 0.5, flatShading: true };
  }
  if (model === 'bk-calculator' && /Buttons|Glass/.test(name)) {
    // pale keys with a cobalt one in the corner; the glass over the display is lit
    if (/Buttons/.test(name)) {
      const enter = F.step(0.019, p.x).mul(F.step(0.052, p.z));
      return { colorNode: F.mix(F.color(0xe9f3ff), F.color(0x3f6bee), enter), roughness: 0.45 };
    }
    const lit = F.mix(F.color(0x2a62ee), F.color(0x9fe4ff), F.smoothstep(-0.03, 0.03, p.x));
    return { colorNode: lit.mul(0.3), emissiveNode: lit.mul(0.7), roughness: 0.3 };
  }
  if (model === 'bk-charger-stand' && /White$/.test(name)) {
    // a pale dish to lay things in, and a ring of light on the tilted plate
    const dish = within(p.xz.sub(F.vec2(0, 0.0217)).length().sub(0.0288), blur(p.xz))
      .mul(F.step(0.01, p.y))
      .mul(F.step(p.y, 0.02));
    const q = F.vec2(p.x, p.y.sub(0.1258).mul(0.865).sub(p.z.add(0.0226).mul(0.501)));
    const front = within(q.length().sub(0.0245), blur(q)).mul(F.step(0.3, F.dot(F.normalGeometry, F.vec3(0, 0.501, 0.865))));
    const ring = within(q.length().sub(0.02).abs().sub(0.0011), blur(q)).mul(front);
    return {
      colorNode: F.mix(F.color(0xa0c9ff), F.color(0xe3efff), F.max(dish, front)),
      emissiveNode: F.vec3(0.3, 0.72, 1.05).mul(ring.mul(0.8)),
      roughness: 0.5,
    };
  }
  if (model === 'bk-ip-phone') {
    // pale keys and a small lit display on the slope beside the handset: `rise` is metres above it, `q` lies along it
    const slope = F.vec3(0, 0.794, 0.608),
      rise = F.dot(p, slope).sub(0.0656),
      q = F.vec2(p.x, p.y.mul(0.608).sub(p.z.mul(0.794)));
    const soft = blur(q);
    const beside = F.step(0.002, p.x)
      .mul(F.step(-0.038, q.y))
      .mul(F.step(0.95, F.dot(F.normalGeometry, slope)));
    const keys = F.step(0.0016, rise).mul(F.step(rise, 0.0045)).mul(beside);
    const display = within(box(q, 0.0965, 0.0547, 0.157, 0.0165, 0.003), soft).mul(beside);
    const lit = F.mix(F.color(0x2a62ee), F.color(0x9fe4ff), F.smoothstep(0.02, 0.17, p.x));
    return {
      colorNode: F.mix(F.mix(F.color(0xa0c9ff), F.color(0xe9f3ff), keys), lit.mul(0.3), display),
      emissiveNode: lit.mul(display).mul(0.7),
      roughness: 0.45,
    };
  }
  if (model === 'bk-ipad-stand' && /^Cube/.test(name)) {
    // a landscape on the glass, in the blues of the screen in the meeting room
    const q = F.vec2(p.x, p.y.add(p.z).mul(Math.SQRT1_2).sub(0.0912)),
      soft = blur(q);
    const front = F.step(0.6, F.normalGeometry.y.sub(F.normalGeometry.z).mul(Math.SQRT1_2));
    const shown = within(box(q, 0, 0, 0.262, 0.197, 0.007), soft).mul(front),
      glass = within(box(q, 0, 0, 0.274, 0.209, 0.012), soft).mul(front);
    const hill = (height, sway, turn, phase) => within(q.y.sub(q.x.mul(turn).add(phase).sin().mul(sway)).sub(height), soft);
    const sky = F.mix(F.color(0xc8f2ff), F.color(0x3d7df6), F.smoothstep(-0.03, 0.1, q.y));
    const sun = within(q.sub(F.vec2(0.055, 0.035)).length().sub(0.019), soft);
    const far = F.mix(F.mix(sky, F.color(0xf6fdff), sun), F.color(0x6ca4fb), hill(-0.012, 0.016, 27, 0.4));
    const view = F.mix(far, F.color(0x1f4fe0), hill(-0.048, 0.013, 21, 2.6));
    return {
      colorNode: F.mix(F.mix(F.color(0xdbe9ff), F.color(0x16307c), glass), view.mul(0.18), shown),
      emissiveNode: view.mul(shown).mul(0.82),
      roughness: 0.24,
    };
  }
  if (model === 'kit-reception' && /Beige/.test(name)) {
    // the lip in front: white above, sky blue below, and the thin light of the panel under it along its lower edge
    const side = F.float(1).sub(F.normalWorld.y.abs()).mul(F.step(0.8, p.y));
    const tone = F.mix(F.color(0xa6c8ff), F.color(0xffffff), F.smoothstep(0.87, 1.07, p.y));
    const light = hairline(p.y.sub(0.872), 0.004, 0.014);
    return {
      colorNode: F.mix(F.color(0xf2f6ff), tone, side),
      emissiveNode: tone
        .mul(0.2)
        .add(F.vec3(0.46, 0.79, 1.1).mul(light.mul(0.4)))
        .mul(side),
      roughness: 0.42,
    };
  }
  return null;
}

// A broad slanted reflection and a thin one beside it, sliding over the glass as the view turns.
// `bend` moves it along the glass, in metres; `turn` is how far the glass is turned from the view.
function sheen(F, bend = 0, turn = F.normalView.x) {
  const p = F.positionWorld;
  const stripe = p.x.add(p.z).add(bend).add(p.y.mul(0.56)).add(turn.mul(0.65)).mul(0.27).fract().sub(0.5).abs();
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
  const m = new T.MeshStandardNodeMaterial({
    name,
    side: ribs ? T.FrontSide : T.DoubleSide, // one layer of ribs, the one towards the view
    transparent: true,
    depthWrite: false,
    roughness: ribs ? 0.6 : 0.26,
  });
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
    const strip = hairline(y.sub(0.57), 0.002, 0.01);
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
    const lip = hairline(y.sub(0.335), 0.004, 0.023);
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
      /* Each rib bends what it mirrors, so a reflection starts over at every one of them, and between two ribs runs a blue
         groove. By the place across the mesh's own rib (blender/even_flutes.cjs), so shape and shade agree. From afar,
         where a rib is finer than a pixel or two, all of it fades into its average, which keeps the glass quiet. */
      // (a rib of one flat face, flutes.js, marked by its uv.y: a pixel covers more of it than of the four that curve, and its
      // stripes would fade sooner than theirs)
      const face = F.mix(1, cast.flatRib, F.step(1.5, F.uv().y));
      const kept = F.smoothstep(0.16, 0.42, pixelOf(across).div(cast.rib).mul(face)).oneMinus();
      const place = F.uv().x.sub(0.5).mul(2).mul(kept);
      const bulge = place
        .mul(place)
        .oneMinus()
        .sub(kept.oneMinus().mul(1 / 3)); // 1 along a rib's middle, 0 in the groove
      const turned = F.cameraWorldMatrix.mul(F.vec4(0, 0, 1, 0)).xz;
      const broken = sheen(F, place.mul(0.42), turned.x.add(turned.y));
      const frost = F.float(1).sub(F.smoothstep(0.32, 2.15, y));
      m.opacityNode = frost.mul(bulge.mul(-0.13).add(0.31)).add(broken.mul(0.16)).add(0.03);
      m.emissiveNode = blue
        .mul(0.26)
        .add(bulge.mul(bulge).mul(0.3))
        .add(F.vec3(0.84, 1, 1.12).mul(broken.mul(0.55)));
    }
  }
  // The light probe, as the even light it is on upright panes: they lie several deep, and each read it twice a pixel for a
  // reflection nobody could tell from a flat tone (the streaks above are the reflections one sees).
  m.setupEnvironment = () => null;
  m.emissiveNode = m.emissiveNode.add(m.colorNode.mul(0.25)).add(0.004);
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

/* What the glass walls and the windows do to the sunlight behind them (glassLight in studio-art.js), for the floor and the
   walls: a function that adds the picture to a material and returns the colour to multiply its light by, or null in an office
   without glass. A point on a wall takes the colour of the floor its light would have reached, if that light has been through the glass by
   then (it came through higher up than the point is) and the wall faces the sun. */
function throughGlass(root) {
  const panes = [],
    all = [];
  root.traverse(o => {
    const sky = o.isMesh && o.material.name === 'window';
    if (!sky && !(o.isMesh && o.material.name === 'glass')) return;
    const { min, max } = new T.Box3().setFromObject(o);
    all.push({ min, max, sky });
    // a window lets the sun in only on the side it comes from (the office stands round the origin)
    const k = max.x - min.x > max.z - min.z ? 'z' : 'x';
    if (!sky || (min[k] + max[k]) * sunFall[k] < 0) panes.push({ min, max, sky });
  });
  if (!panes.length) return null;
  const fall = [sunFall.x / -sunFall.y, sunFall.z / -sunFall.y],
    light = glassLight(panes, fall);
  const map = new T.DataTexture(light.data, light.width, light.height);
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  const through = (m, wall = false) => {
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
  through.panes = all;
  return through;
}

/* The glass walls and the windows mirrored in the polished floor, for its shader. The view has no perspective, so every pixel
   looks the same way: the mirrored line of sight is followed to the plane of each pane, and what counts is how high up it
   gets there. No second drawing of the room. Returns how much glass wall (x) and window (y) a pixel shows, 0 to 1. */
function mirrored(F, p, panes) {
  const look = F.cameraWorldMatrix.mul(F.vec4(0, 0, -1, 0)).xyz,
    planes = new Map();
  for (const { min, max, sky } of panes) {
    const alongX = max.x - min.x > max.z - min.z,
      [a, b] = alongX ? ['z', 'x'] : ['x', 'z'],
      at = (min[a] + max[a]) / 2,
      key = a + at.toFixed(2);
    if (!planes.has(key)) planes.set(key, { alongX, at, spans: [] });
    planes.get(key).spans.push([min[b], max[b], sky, min.y, max.y]);
  }
  let wall = F.float(0),
    window = F.float(0);
  for (const { alongX, at, spans } of planes.values()) {
    const [here, beside] = alongX ? [p.y, p.x] : [p.x, p.y],
      [ahead, aside] = alongX ? [look.z, look.x] : [look.x, look.z];
    const run = F.float(at).sub(here).div(ahead.add(0.0001)),
      height = run.mul(look.y.negate()),
      place = beside.add(aside.mul(run)),
      soft = height.abs().mul(0.09).add(0.012); // the higher up, the more the floor blurs it
    const within = (v, from, to) =>
      F.smoothstep(soft.negate(), soft, v.sub(from)).mul(F.smoothstep(soft.negate(), soft, F.float(to).sub(v)));
    const fade = F.exp(height.max(0).mul(-1.35)).mul(F.step(0, height));
    for (const [from, to, sky, low, high] of spans) {
      if (sky) window = F.max(window, within(place, from, to).mul(within(height, low, high)));
      else wall = F.max(wall, within(place, from, to).mul(fade));
    }
  }
  return F.vec2(wall, window);
}

// What the sun does not reach is lit by the sky and the cobalt around it: the baked shade was a neutral grey, which looked
// like dirt on white. Cooler and a little lighter the deeper it is; the lit floor and walls keep their white. The floor
// takes more of the blue: it lies beside blue rugs and under blue glass, while a wall that blue no longer reads as white.
function skyShade(F, value, deepest) {
  return F.mix(F.vec3(...deepest), F.vec3(1), F.smoothstep(0.2, 1, value));
}

function studioWall(map, tint, glass) {
  const F = T.TSL,
    m = new T.MeshBasicNodeMaterial({ map, color: tint });
  const y = F.positionWorld.y;
  const bounce = F.mix(F.vec3(0.72, 0.78, 0.91), F.vec3(0.94, 0.956, 1), F.smoothstep(0.04, 2.9, y));
  // the baked light, its darkest corners opened up a little: they went grey in a room that is white
  const baked = F.dot(F.materialColor.rgb, F.vec3(0.2126, 0.7152, 0.0722)),
    value = baked.add(baked.oneMinus().max(0).pow2().mul(0.6));
  m.colorNode = bounce
    .mul(value.min(1.19))
    .mul(skyShade(F, value, [0.94, 1.14, 1.58]))
    .add(daylight(F.positionWorld).mul(0.13));
  // a skirting board: satin blue like the foot of the glass walls, with a fine light along its top
  const soft = pixelOf(y).mul(0.6).max(0.0005);
  const board = F.smoothstep(soft.negate(), soft, y.sub(0.085)).oneMinus(),
    lit = F.smoothstep(soft.negate(), soft, y.sub(0.077).abs().sub(0.004)).oneMinus();
  const tone = F.mix(F.color(0x7ea4ee), F.color(0xc4dcff), F.smoothstep(0, 0.08, y)).mul(value.min(1.1).mul(0.35).add(0.68));
  m.colorNode = F.mix(F.mix(m.colorNode, tone, board), F.vec3(0.8, 0.95, 1.1), lit.mul(0.75));
  if (glass) m.colorNode = m.colorNode.mul(glass(m, true));
  return m;
}

// Decode the lane once per fragment. Using distance along the actual arc
// lets both ends of a strip turn the corner independently.
function movingStrips(m, uv, base, footprint) {
  const F = T.TSL,
    LAP = 12.5; // seconds from one strip's place to the next one's
  m.flow = ctex(2048, 1536, flowMap).tex;
  m.flow.colorSpace = T.NoColorSpace;
  const field = F.texture(m.flow, uv).rgb;
  const phase = F.dot(field.rg, F.vec2(512 / 257, 2 / 257));
  const lane = field.b.mul(255).sub(128).div(127);
  const t = REDUCE ? F.float(0.165) : F.time.div(LAP).add(0.165);
  const along = phase.sub(t).add(0.5).fract().sub(0.5).abs().mul(spacing);
  const across = F.float(1).sub(lane.abs()).mul(0.16);
  const d = F.vec2(along.sub(0.12).max(0), across).length();
  const warm = F.step(0, lane);
  const ink = F.mix(F.vec3(0.024, 0.12, 1.32), F.vec3(1.55, 0.18, 0.009), warm);
  const soft = footprint.mul(0.6).max(0.0075); // an edge is never narrower than a pixel: from afar it came out ragged
  const edge = at => F.float(1).sub(F.smoothstep(soft.negate(), soft, d.sub(at)));
  const core = edge(0.029);
  const rim = edge(0.041);
  const halo = F.float(1).sub(F.smoothstep(0.01, 0.147, d));
  // on Medium and High the frames add up, which drew each strip a blurred tail as long as itself: where one is, or was up to
  // five frames ago, the new frame counts for half (fresh.js). On a slow machine it goes further between two frames
  let drawn = 0;
  const ran = F.uniform(0)
    .setGroup(F.renderGroup)
    .onRenderUpdate(({ time }, self) => {
      if (time !== drawn) self.value = clamp(((time - drawn) * 5 * spacing) / LAP, 0.08, 6);
      drawn = time;
    });
  const behind = F.vec2(along.sub(0.12).sub(ran).max(0), across).length();
  m.freshNode = F.step(behind, 0.15).mul(0.5);
  const plate = F.mix(base, F.vec3(0.86, 0.94, 1.14), rim);
  return F.mix(plate, ink, core).add(ink.mul(halo.mul(halo)).mul(0.58));
}

/* The floor's lines, worked out at each pixel from their distance in metres: seams, route wires, the ends of the wires and
   the mint nodes (studio-art.js has their measures; blender/floor_pictures.js draws the same floor for Blender). They were one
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

const FLOOR_ROUGH = 0.54; // how matt the poured floor is

// White ceramic with fine stippling and the recessed route pattern.
function studioFloor(m, glass) {
  const F = T.TSL,
    p = F.positionWorld.xz,
    pixel = pixelOf(p).max(0.0001);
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
  // no band of sun in the shade of a wall: it cut that shade into separate smudges
  const stripe = daylight(F.positionWorld).mul(F.smoothstep(0.25, 0.95, value));
  const light = F.mix(F.vec3(0.796, 0.821, 0.882), F.vec3(1.135, 1.158, 1.19), stripe)
    .mul(value.min(1.19))
    .mul(skyShade(F, value, [0.84, 1.13, 1.82]));
  const detail = F.vec3(1).sub(stipple.mul(0.195));
  // The conductors are recessed artwork, never extra coplanar meshes.
  const { art, lamp } = floorLines(m, p, footprint);
  let base = light
    .mul(art)
    .mul(detail)
    .mul(glass ? glass(m) : 1);
  if (glass) {
    const seen = mirrored(F, p, glass.panes);
    base = base.mul(F.mix(F.vec3(1), F.vec3(0.6, 0.74, 1.02), seen.x.mul(0.8))).add(F.vec3(0.05, 0.085, 0.11).mul(seen.y));
  }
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
  m.emissiveNode = movingStrips(m, p.div(F.vec2(22.4, -16.8)).add(0.5), m.emissiveNode, footprint);
  m.metalness = 0;
  m.roughnessNode = F.float(FLOOR_ROUGH);
  m.emissiveNode = m.emissiveNode.add(floorGloss(F));
}

/* What the sun, its fill light and the light probe leave on the floor. The floor is flat and black under its own light,
   and the camera has no perspective, so all of it is one colour for the whole picture: the corners of the floor work it
   out, with the 3D library's own formulas, and the pixels only add it. */
function floorGloss(F) {
  const up = F.vec3(0, 1, 0),
    eye = F.normalize(F.cameraWorldMatrix.mul(F.vec4(0, 0, 1, 0)).xyz),
    nv = eye.y.clamp(0.001, 1),
    a2 = FLOOR_ROUGH ** 4;
  const lamp = (light, toward) => {
    const colour = F.uniform(new T.Color(), 'color').onRenderUpdate((f, self) =>
      self.value.copy(light.color).multiplyScalar(light.intensity),
    );
    const to = F.uniform(new T.Vector3()).onRenderUpdate((f, self) => toward(self.value)),
      half = F.normalize(to.add(eye)),
      nl = to.y.max(0.001),
      facet = F.float(a2).div(
        half.y
          .mul(half.y)
          .mul(a2 - 1)
          .add(1)
          .pow(2)
          .mul(Math.PI),
      ),
      lean = (one, other) =>
        one.mul(
          other
            .mul(other)
            .mul(1 - a2)
            .add(a2)
            .sqrt(),
        ),
      seen = F.float(0.5).div(lean(nl, nv).add(lean(nv, nl))),
      rim = F.float(1).sub(eye.dot(half).clamp(0, 1)).pow(5).mul(0.96).add(0.04);
    return colour.mul(facet.mul(seen).mul(rim).mul(nl));
  };
  const share = F.DFGLUT({ dotNV: nv, roughness: F.float(FLOOR_ROUGH) }),
    lost = F.float(1).sub(share.x.add(share.y)),
    once = share.x.mul(0.04).add(share.y),
    again = once.mul(0.0857).div(F.float(1).sub(lost.mul(0.0857))),
    mirror = F.normalize(F.mix(F.reflect(eye.negate(), up), up, a2)),
    room = F.pmremTexture(studioEnv(), mirror, F.float(FLOOR_ROUGH))
      .mul(F.materialEnvIntensity)
      .mul(once.add(again.mul(lost)));
  return F.vertexStage(
    room
      .add(lamp(sun, v => v.copy(sunFall).negate().normalize()))
      .add(lamp(fill, v => v.copy(fill.position).sub(fill.target.position).normalize())),
  );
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
  const glow = hairline(p.y.add(0.008), 0.001, 0.006);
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

export { studioMaterials, studioHues, studioFloor, studioWall, studioBase, throughGlass };
