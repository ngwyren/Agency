/* Original surface artwork shared by the streamed miniature and the packed Blender scene.
   All coordinates on the white base are in metres. Positive Z points to reception.
   The app draws the floor's lines in its shader, from routeField and the measures in `ink` (studioFloor), so they stay sharp
   at every zoom; inlays and beaconMap are the same floor as pictures, for the Blender scene. */
import { spans, nodes, tiles, tracks, spacing } from './studio-routes.js';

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

function inlays(g, w, h) {
  g.fillStyle = 'white';
  g.fillRect(0, 0, w, h);
  g.save();
  g.translate(w / 2, h / 2);
  g.scale(w / 22.4, h / 16.8);
  g.lineCap = 'round';
  g.lineJoin = 'round';

  // Draw the grout first and replace it under the inlay. A single texture
  // keeps the seam, its rounded corners and every branching stroke registered
  // at all zoom levels, including in the packed Blender material.
  const panels = new window.Path2D();
  // Keep the last row whole on each side. Only the 24 × 17 complete
  // panels are drawn; the white perimeter continues to the slab edge.
  const { pitch, columns, rows, radius } = tiles;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) panels.roundRect((i - columns / 2) * pitch, (j - rows / 2) * pitch, pitch, pitch, radius);
  for (const [width, colour] of ink.seam) {
    g.strokeStyle = colour;
    g.lineWidth = width;
    g.stroke(panels);
  }
  const wire = new window.Path2D();
  for (const line of spans) {
    wire.moveTo(line[0].x, line[0].z);
    for (const pt of line.slice(1)) wire.lineTo(pt.x, pt.z);
  }
  // Stroke the entire network once per layer. Drawing each segment separately
  // would leave white gaps where a branch touches a longer run.
  for (const [width, colour] of ink.wire) {
    g.lineWidth = width;
    g.strokeStyle = colour;
    g.stroke(wire);
  }
  const dot = (x, y, r, colour) => {
    g.fillStyle = colour;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  for (const p of wireEnds()) for (const [r, colour] of ink.end) dot(p.x, p.z, r, colour);
  const { outer, shade, ring, mint, fall, stops, spot, shine } = ink.node;
  for (const [x, z] of nodes) {
    // Small inset glass contacts centred on the actual walking paths.
    dot(x + shade[0], z + shade[1], ...outer);
    dot(x, z, ...ring);
    const contact = g.createLinearGradient(x + fall[0][0], z + fall[0][1], x + fall[1][0], z + fall[1][1]);
    for (const [at, colour] of stops) contact.addColorStop(at, colour);
    dot(x, z, mint, contact);
    dot(x + shine[0], z + shine[1], ...spot);
  }
  g.restore();
}

// The mint junctions have a separate, stationary glow.
function beaconMap(g, w, h) {
  g.fillStyle = 'black';
  g.fillRect(0, 0, w, h);
  g.save();
  g.translate(w / 2, h / 2);
  g.scale(w / 22.4, h / 16.8);
  for (const [x, z] of nodes) {
    const lamp = g.createRadialGradient(x, z, 0, x, z, 0.22);
    for (let i = 0; i <= 32; i++) {
      const r = (i / 32) * 0.22;
      const v = 0.7 * Math.exp(-((r / 0.057) ** 2)) + 0.3 * Math.exp(-((r / 0.115) ** 2));
      lamp.addColorStop(i / 32, 'rgb(' + [56, 255, 207].map(c => Math.round(c * v)).join(',') + ')');
    }
    g.fillStyle = lamp;
    g.fillRect(x - 0.22, z - 0.22, 0.44, 0.44);
  }
  g.restore();
}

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
export { ink, field, inlays, ribbons, beaconMap, flowMap, routeField };
