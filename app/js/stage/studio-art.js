/* Original surface artwork shared by the streamed miniature and the packed Blender scene.
   All coordinates on the white base are in metres. Positive Z points to reception.
   The app draws the floor's lines in its shader, from routeField and the measures in `ink` (studioFloor), so they stay sharp
   at every zoom. blender/floor_pictures.js draws the same floor as pictures, for the Blender scene. */
import { spans, nodes, tracks, spacing, wireEnds } from './studio-routes.js';

// The floor's lines, widest layer first: [width of a line or radius of a dot, colour]. A node's outer dot lies `shade` off
// its centre and its bright spot `shine` off it; `fall` is where the mint gradient starts and ends.
const ink = {
  seam: [
    [0.041, '#fbfcff'],
    [0.012, '#d5deed'],
  ],
  wire: [
    [0.06, '#ffffff'],
    [0.048, '#dce4fa'],
    [0.034, '#f4f6ff'],
    [0.018, '#4566e6'],
    [0.008, '#819fff'],
  ],
  end: [
    [0.063, '#dbe6fa'],
    [0.049, '#ffffff'],
    [0.031, '#4767e8'],
  ],
  node: {
    outer: [0.085, '#dce6fa'],
    shade: [0.012, -0.009],
    ring: [0.079, '#f6fcff'],
    mint: 0.058,
    fall: [
      [-0.036, 0.045],
      [0.03, -0.047],
    ],
    stops: [
      [0, '#62f5dc'],
      [0.39, '#06dab6'],
      [1, '#0094ae'],
    ],
    spot: [0.012, '#acfff3'],
    shine: [-0.017, 0.023],
  },
};

// Visit the texels of a w x h map of the floor within `reach` of the segment a-b, by their place from a. Works in floor
// metres and touches only the segment's narrow bounding box.
function around(w, h, a, b, reach, visit) {
  const scale = w / 22.4;
  const x0 = Math.max(0, Math.floor(w / 2 + (Math.min(a.x, b.x) - reach) * scale));
  const x1 = Math.min(w, Math.ceil(w / 2 + (Math.max(a.x, b.x) + reach) * scale));
  const y0 = Math.max(0, Math.floor(h / 2 + (Math.min(a.z, b.z) - reach) * scale));
  const y1 = Math.min(h, Math.ceil(h / 2 + (Math.max(a.z, b.z) + reach) * scale));
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) visit((x + 0.5 - w / 2) / scale - a.x, (y + 0.5 - h / 2) / scale - a.z, 4 * (y * w + x));
}

/* Where the wires run, for the floor's shader. Each texel holds
     RG  the way to the nearest point of a wire, up to field.reach metres each way (128 is none). It passes through zero
         evenly across a wire, so blending four texels gives the exact distance: a line far finer than a texel stays sharp
     B   how near the end of a wire is: 1 on it, 0 from field.end metres
     A   1 around a mint node, a half along the wires, 0 where RG means nothing */
const field = { width: 2048, height: 1536, reach: 0.1, end: 0.09 };
function routeField() {
  const { width: w, height: h, reach, end } = field,
    data = new Uint8Array(w * h * 4),
    best = new Float32Array(w * h).fill(Infinity);
  for (const line of spans)
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        dx = line[i].x - a.x,
        dz = line[i].z - a.z,
        len2 = dx * dx + dz * dz;
      around(w, h, a, line[i], 0.3, (x, z, k) => {
        const t = Math.max(0, Math.min(1, (x * dx + z * dz) / len2)),
          px = x - t * dx,
          pz = z - t * dz,
          d2 = px * px + pz * pz;
        if (d2 >= best[k / 4]) return;
        best[k / 4] = d2;
        const unit = 127 / Math.max(reach, Math.sqrt(d2));
        data[k] = Math.round(128 + px * unit);
        data[k + 1] = Math.round(128 + pz * unit);
        data[k + 3] = d2 < 0.04 ? 128 : 0;
      });
    }
  for (const p of wireEnds())
    around(w, h, p, p, end, (x, z, k) => {
      data[k + 2] = Math.max(data[k + 2], Math.round(255 * (1 - Math.hypot(x, z) / end)));
    });
  for (const [x, z] of nodes) {
    const p = { x, z };
    around(w, h, p, p, 0.25, (dx, dz, k) => {
      if (Math.hypot(dx, dz) < 0.25) data[k + 3] = 255;
    });
  }
  return data;
}

/* What is drawn on the whiteboard, in metres from its middle: arrows between the four paper notes and three lines of text.
   Each texel holds how near the arrows (R), the text (G) and the shadow of a note (B) are: 1 on them, 0 from `reach` away.
   `notes` are the notes' middles and how far they are turned, `papers` their colour and the ink on them. */
const board = {
  width: 450,
  height: 300,
  wide: 1.8,
  tall: 1.2,
  middle: 1.33, // metres above the floor
  reach: 0.04,
  notes: [
    [0.4464, 0.2879, -0.1855],
    [-0.555, 0.2889, 0.067],
    [-0.2579, -0.0521, -0.1855],
    [0.4601, -0.1358, 0.0471],
  ],
  papers: [
    [0x47ccef, 0x1279ad],
    [0x829cff, 0x3346c9],
    [0xffaf79, 0xcf5b22],
    [0x6b9aff, 0x2450cf],
  ],
};
function boardField() {
  const { width: w, height: h, wide, tall, reach } = board,
    data = new Uint8Array(w * h * 4);
  // texels up to `reach` round a box, and how near they are to what `off` measures the distance to
  const mark = (channel, x0, x1, y0, y1, off) => {
    const at = (v, size, n) => Math.min(n, Math.max(0, Math.round((v / size + 0.5) * n)));
    for (let j = at(y0 - reach, tall, h); j < at(y1 + reach, tall, h); j++)
      for (let i = at(x0 - reach, wide, w); i < at(x1 + reach, wide, w); i++) {
        const near = 1 - Math.max(0, off(((i + 0.5) / w - 0.5) * wide, ((j + 0.5) / h - 0.5) * tall)) / reach,
          k = 4 * (j * w + i) + channel;
        data[k] = Math.max(data[k], Math.round(255 * near));
      }
  };
  const stroke = (channel, points) => {
    for (let k = 1; k < points.length; k++) {
      const [ax, ay] = points[k - 1],
        [bx, by] = points[k],
        dx = bx - ax,
        dy = by - ay;
      mark(channel, Math.min(ax, bx), Math.max(ax, bx), Math.min(ay, by), Math.max(ay, by), (x, y) => {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
        return Math.hypot(x - ax - t * dx, y - ay - t * dy);
      });
    }
  };
  const curve = (a, b, c, d) =>
    Array.from({ length: 15 }, (_, i) => {
      const t = i / 14,
        s = 1 - t;
      return [0, 1].map(k => s * s * s * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t * t * t * d[k]);
    });
  const arrows = [
    [
      [-0.41, 0.288],
      [0.28, 0.288],
    ],
    [
      [0.246, 0.316],
      [0.28, 0.288],
      [0.246, 0.26],
    ],
    curve([-0.56, 0.164], [-0.556, 0.0266], [-0.5014, -0.0446], [-0.396, -0.05]),
    [
      [-0.424, -0.018],
      [-0.396, -0.05],
      [-0.432, -0.07],
    ],
    curve([-0.128, -0.052], [0.04, -0.05], [0.138, -0.14], [0.314, -0.14]),
    [
      [0.282, -0.11],
      [0.314, -0.14],
      [0.28, -0.166],
    ],
    [
      [0.45, 0.148],
      [0.45, 0],
    ],
    [
      [0.422, 0.032],
      [0.45, 0],
      [0.478, 0.032],
    ],
  ];
  for (const points of arrows) stroke(0, points);
  for (const [y, end] of [
    [-0.264, -0.084],
    [-0.322, -0.152],
    [-0.38, -0.26],
  ])
    stroke(1, [
      [-0.374, y],
      [end, y],
    ]);
  for (const [x, y, turn] of board.notes) {
    const cx = x + 0.004, // the light comes from the upper left
      cy = y - 0.01,
      c = Math.cos(turn),
      s = Math.sin(turn);
    mark(2, cx - 0.11, cx + 0.11, cy - 0.09, cy + 0.09, (px, py) => {
      const u = Math.abs((px - cx) * c + (py - cy) * s) - 0.082,
        v = Math.abs((py - cy) * c - (px - cx) * s) - 0.0595;
      return Math.hypot(Math.max(u, 0), Math.max(v, 0));
    });
  }
  return data;
}

// Bake once. RG stores 16-bit distance along the lane (two repeats across
// the loop). B stores signed proximity to its centre, positive for orange.
// No texture updates, extra geometry or per-frame path sampling are needed.
function flowMap(g, w, h) {
  g.fillStyle = 'rgb(0,0,128)';
  g.fillRect(0, 0, w, h);
  const image = g.getImageData(0, 0, w, h);
  const data = image.data;
  const reach = 0.16,
    paint = (a, b, visit) => around(w, h, a, b, reach, visit);
  for (const { points, offset, orange } of tracks) {
    let s = offset * spacing;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        dx = b.x - a.x,
        dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      paint(a, b, (x, z, k) => {
        const t = Math.max(0, Math.min(1, (x * dx + z * dz) / (len * len)));
        const weight = Math.round(127 * (1 - Math.hypot(x - t * dx, z - t * dz) / reach));
        if (weight <= Math.abs(data[k + 2] - 128)) return;
        const code = Math.round((65535 * (s + t * len)) / (2 * spacing));
        data[k] = code >> 8;
        data[k + 1] = code & 255;
        data[k + 2] = 128 + (orange ? weight : -weight);
      });
      s += len;
    }
  }
  // Let each moving bar pass beneath the glass contact at a junction.
  for (const [x, z] of nodes) {
    const p = { x, z };
    paint(p, p, (dx, dz, k) => {
      const r = Math.hypot(dx, dz);
      if (r < 0.09) data[k + 2] = 128 + Math.round((data[k + 2] - 128) * Math.max(0, (r - 0.068) / 0.022));
    });
  }
  g.putImageData(image, 0, 0);
}

// A set of translucent folded ribbons on the meeting-room display.
function ribbons(g, w, h) {
  const sky = g.createLinearGradient(0, h, w, 0);
  sky.addColorStop(0, '#082690');
  sky.addColorStop(0.48, '#1255dc');
  sky.addColorStop(1, '#94edff');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 6; i++) {
    const y = h * (0.51 + 0.075 * i);
    const fill = g.createLinearGradient(0, y - h * 0.24, 0, y + h * 0.3);
    fill.addColorStop(0, i % 2 ? '#ffffffba' : '#63faffbb');
    fill.addColorStop(0.42, i % 2 ? '#1781ebbb' : '#4463edbb');
    fill.addColorStop(1, '#06188acc');
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(w * 0.32, y + h * (0.41 - i * 0.05), w * 0.62, y - h * (0.95 - i * 0.087), w, y - h * 0.21);
    g.lineTo(w, h);
    g.lineTo(0, h);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = '#d6faffac';
    g.lineWidth = 2;
    g.stroke();
  }
}
/* The colour the sun takes on through the glass walls, where it lands on the floor. A pane throws a slanted sheet of light:
   deep cobalt beside its foot, where the glass is sandblasted, and pale, wide and soft further out, as the sun is not a
   point. `panes` are the glass sheets as boxes in metres, `sun` is how far the light moves [x, z] while it falls one metre.
   A pane marked `sky` is a window: the sun itself comes in, brighter than the shade beside the wall, with the window's own
   aqua low down.
   Returns a picture of the part of the floor that is reached, `x`, `z`, `wide`, `deep` in metres; a colour of 128 leaves the
   floor as it is, and 255 doubles it. The frames throw their own live shadow. */
const cast = {
  scale: 64, // texels to a metre
  foot: [0.61, 0.88, 1.32],
  head: [0.91, 0.98, 1.035],
  sill: [0.9, 1.06, 1.3], // the light of a window, from its sill
  lintel: [1.1, 1.15, 1.2], // to its lintel
  lip: 0.335, // the bright line where the sandblasted strip ends (studioPane)
  rib: 0.0425, // metres across a rib of the fluted glass (blender/even_flutes.cjs)
  flatRib: 0.75, // how much larger than a rib's own a pixel is taken to be on a rib of one flat face (studioPane, flutes.js)
  ribs: 83, // the ripples it leaves in the light on the floor
  tall: 3, // metres of height that the picture's fourth channel spans
};
function glassLight(panes, sun) {
  const walls = panes.map(({ min, max, sky }) => {
    const alongX = max.x - min.x > max.z - min.z,
      pane = {
        alongX,
        top: max.y,
        low: sky ? min.y : -1,
        foot: sky ? cast.sill : cast.foot,
        head: sky ? cast.lintel : cast.head,
      };
    return alongX
      ? { ...pane, at: (min.z + max.z) / 2, from: min.x, to: max.x, away: sun[1], slip: sun[0] }
      : { ...pane, at: (min.x + max.x) / 2, from: min.z, to: max.z, away: sun[0], slip: sun[1] };
  });
  const gap = 0.25; // clear floor around it all, so that its far, smaller copies keep a clear rim too
  const ends = (k, i) => panes.flatMap(p => [p.min[k], p.max[k], p.min[k] + p.max.y * sun[i], p.max[k] + p.max.y * sun[i]]);
  const xs = ends('x', 0),
    zs = ends('z', 1),
    x = Math.min(...xs) - gap,
    z = Math.min(...zs) - gap;
  const width = Math.ceil((Math.max(...xs) + gap - x) * cast.scale),
    height = Math.ceil((Math.max(...zs) + gap - z) * cast.scale);
  const light = new Float32Array(width * height * 3).fill(1),
    met = new Float32Array(width * height); // how high on the glass it came through, 0 where there is none
  const ease = v => {
    const t = Math.min(1, Math.max(0, v));
    return t * t * (3 - 2 * t);
  };
  for (const w of walls) {
    const reach = w.top + 0.1, // metres of height
      across = [w.at, w.at + reach * w.away],
      along = [w.from - 0.1, w.to + 0.1, w.from - 0.1 + reach * w.slip, w.to + 0.1 + reach * w.slip];
    const [xr, zr] = w.alongX ? [along, across] : [across, along];
    const x0 = Math.max(0, Math.floor((Math.min(...xr) - x) * cast.scale)),
      x1 = Math.min(width, Math.ceil((Math.max(...xr) - x) * cast.scale)),
      z0 = Math.max(0, Math.floor((Math.min(...zr) - z) * cast.scale)),
      z1 = Math.min(height, Math.ceil((Math.max(...zr) - z) * cast.scale));
    const clear = w.low > 0; // a window: neither ridges nor a sandblasted strip
    // line by line of the light that came through at one height of the pane: all that hangs on the height is worked out once
    const [m0, m1, n0, n1] = w.alongX ? [z0, z1, x0, x1] : [x0, x1, z0, z1],
      [mAt, nAt] = w.alongX ? [z, x] : [x, z];
    for (let m = m0; m < m1; m++) {
      const h = (mAt + (m + 0.5) / cast.scale - w.at) / w.away; // how high on the pane this light came through
      if (h <= 0 || h >= reach) continue;
      const blur = 0.02 + 0.09 * h,
        under = ease((w.top - h) / blur + 0.5),
        over = ease((h - w.low) / blur + 0.5);
      const pale = clear
        ? ease((h - w.low) / (w.top - w.low))
        : Math.sqrt(h / w.top) * 0.85 + 0.15 * ease((h - cast.lip + 0.03) / 0.06);
      const ridges = clear ? 0 : Math.exp(-((cast.ribs * blur) ** 2) / 40),
        line = clear ? 0 : Math.exp(-(((h - cast.lip) / 0.03) ** 2)) * 0.07;
      const tint = w.foot.map((foot, c) => foot + (w.head[c] - foot) * pale);
      for (let n = n0; n < n1; n++) {
        const k = w.alongX ? m * width + n : n * width + m,
          u = nAt + (n + 0.5) / cast.scale - h * w.slip;
        met[k] = Math.max(met[k], h);
        const share = ease((u - w.from) / blur + 0.5) * ease((w.to - u) / blur + 0.5) * under * over;
        if (!share) continue;
        const ridge = ridges && ridges * Math.sin(cast.ribs * (u + w.at)) * 0.07;
        for (let c = 0; c < 3; c++) light[3 * k + c] *= 1 + (tint[c] * (1 + ridge + line) - 1) * share;
      }
    }
  }
  const data = new Uint8Array(width * height * 4);
  new Uint32Array(data.buffer).fill(0x808080); // 128 three times over, and no height: the floor as it is, most of the picture
  for (let n = 0; n < width * height; n++) {
    if (!met[n]) continue;
    for (let c = 0; c < 3; c++) data[4 * n + c] = Math.min(255, Math.round(light[3 * n + c] * 128));
    data[4 * n + 3] = Math.min(255, Math.round((met[n] / cast.tall) * 255));
  }
  return { data, width, height, x, z, wide: width / cast.scale, deep: height / cast.scale };
}

export { board, boardField, cast, ink, field, ribbons, flowMap, routeField, glassLight };
