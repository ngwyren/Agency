/* The office floor as pictures, for the Blender scene: inlays is the floor with its seams, wires and nodes (inlays.png,
   3072 x 2304), beaconMap the glow of the mint nodes (beacons.png, 1536 x 1152). The app does not load this file: it draws the
   same lines in its shader. Both use the app's own routes and measures, so the two floors stay alike.
   Runs in a browser with the repo's root served, as each draws on a canvas: inlays(canvas.getContext('2d'), 3072, 2304). */
import { ink } from '../app/js/stage/studio-art.js';
import { spans, nodes, tiles, wireEnds } from '../app/js/stage/studio-routes.js';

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

export { inlays, beaconMap };
