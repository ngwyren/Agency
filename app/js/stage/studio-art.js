/* Original surface artwork shared by the streamed miniature and the packed Blender scene.
   All coordinates on the white base are in metres. Positive Z points to reception. */
import { spans, nodes, tiles, tracks, spacing } from './studio-routes.js';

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
  for (const [width, ink] of [
    [0.041, '#fbfcff'],
    [0.012, '#d5deed'],
  ]) {
    g.strokeStyle = ink;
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
  for (const [width, ink] of [
    [0.06, '#ffffff'],
    [0.048, '#dce4fa'],
    [0.034, '#f4f6ff'],
    [0.018, '#4566e6'],
    [0.008, '#819fff'],
  ]) {
    g.lineWidth = width;
    g.strokeStyle = ink;
    g.stroke(wire);
  }
  const dot = (x, y, r, colour) => {
    g.fillStyle = colour;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  // Empty destinations end in a recessed contact, not a cut-off line.
  const ends = new Map();
  for (const line of spans)
    for (const point of [line[0], line.at(-1)]) {
      const key = point.x + ',' + point.z;
      ends.set(key, ends.has(key) ? null : point);
    }
  for (const p of ends.values())
    if (p) {
      dot(p.x, p.z, 0.063, '#dbe6fa');
      dot(p.x, p.z, 0.049, '#ffffff');
      dot(p.x, p.z, 0.031, '#4767e8');
    }
  for (const [x, z] of nodes) {
    // Small inset glass contacts centred on the actual walking paths.
    dot(x + 0.012, z - 0.009, 0.085, '#dce6fa');
    dot(x, z, 0.079, '#f6fcff');
    const contact = g.createLinearGradient(x - 0.036, z + 0.045, x + 0.03, z - 0.047);
    contact.addColorStop(0, '#62f5dc');
    contact.addColorStop(0.39, '#06dab6');
    contact.addColorStop(1, '#0094ae');
    dot(x, z, 0.058, contact);
    dot(x - 0.017, z + 0.023, 0.012, '#acfff3');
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

// Bake once. RG stores 16-bit distance along the lane (two repeats across
// the loop). B stores signed proximity to its centre, positive for orange.
// No texture updates, extra geometry or per-frame path sampling are needed.
function flowMap(g, w, h) {
  g.fillStyle = 'rgb(0,0,128)';
  g.fillRect(0, 0, w, h);
  const image = g.getImageData(0, 0, w, h);
  const data = image.data;
  const scale = w / 22.4,
    reach = 0.16;
  // Work in floor metres. Each segment touches only its narrow bounding box.
  function paint(a, b, visit) {
    const x0 = Math.max(0, Math.floor(w / 2 + (Math.min(a.x, b.x) - reach) * scale));
    const x1 = Math.min(w, Math.ceil(w / 2 + (Math.max(a.x, b.x) + reach) * scale));
    const y0 = Math.max(0, Math.floor(h / 2 + (Math.min(a.z, b.z) - reach) * scale));
    const y1 = Math.min(h, Math.ceil(h / 2 + (Math.max(a.z, b.z) + reach) * scale));
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) visit((x + 0.5 - w / 2) / scale - a.x, (y + 0.5 - h / 2) / scale - a.z, 4 * (y * w + x));
  }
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
export { inlays, ribbons, beaconMap, flowMap };
