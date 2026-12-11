/* A black glass induction hob, drawn here rather than taken from a model: the kitchen set's own hob is a flat photo of a gas
   hob laid on the worktop (with a maker's name on it), which blurs into a grey smear at the office's slanting view. This
   one is a slab of glossy black glass the size of the old one, with four cooking zones and a touch strip at the front,
   no name on it. stream.json says where it goes (a model's hob box) and which part of the model it stands in for. */
import { T } from './core.js';
import { ctex } from './materials.js';

// the glass top: cooking zones as faint rings, a touch strip along the front edge (the canvas's top is the hob's back)
function paintTop(g, w, h) {
  g.fillStyle = '#0a0a0c';
  g.fillRect(0, 0, w, h);
  const ring = (x, y, r) => {
    g.strokeStyle = '#4a4a52';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(x * w, y * h, r * w, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = '#26262b';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x * w, y * h, r * w * 0.62, 0, Math.PI * 2);
    g.stroke();
    // four short marks to set a pan on the middle
    g.strokeStyle = '#3a3a41';
    g.lineWidth = 3;
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2,
        c = Math.cos(a),
        s = Math.sin(a);
      g.beginPath();
      g.moveTo(x * w + c * r * w * 1.06, y * h + s * r * w * 1.06);
      g.lineTo(x * w + c * r * w * 1.16, y * h + s * r * w * 1.16);
      g.stroke();
    }
  };
  ring(0.27, 0.3, 0.17); // left: a large zone at the back, a small one in front
  ring(0.27, 0.68, 0.12);
  ring(0.73, 0.3, 0.13); // right: a small one at the back, a large one in front
  ring(0.73, 0.66, 0.16);
  // the touch strip: a slider with its steps, a dot for each zone, and the power key
  const y = h * 0.92;
  g.strokeStyle = '#2c2c32';
  g.lineWidth = 2;
  g.strokeRect(w * 0.2, y - h * 0.045, w * 0.6, h * 0.09);
  g.strokeStyle = '#55555e';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(w * 0.36, y);
  g.lineTo(w * 0.66, y);
  g.stroke();
  g.fillStyle = '#55555e';
  for (let k = 0; k <= 9; k++) g.fillRect(w * (0.36 + k * 0.0333) - 1.5, y - h * 0.018, 3, h * 0.012);
  for (let k = 0; k < 4; k++) {
    g.beginPath();
    g.arc(w * (0.24 + k * 0.03), y, w * 0.006, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = '#6a6a74';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(w * 0.74, y, w * 0.014, -Math.PI * 0.3, Math.PI * 1.3);
  g.moveTo(w * 0.74, y - w * 0.02);
  g.lineTo(w * 0.74, y - w * 0.004);
  g.stroke();
}
let top = null,
  edge = null;
// box: [[x0, y0, z0], [x1, y1, z1]] in the model's own frame, y0 the worktop it sits on
function makeHob(box) {
  const [a, b] = box,
    w = b[0] - a[0],
    hh = b[1] - a[1],
    d = b[2] - a[2];
  if (!top) {
    const t = ctex(1024, Math.round((1024 * d) / w), paintTop).tex;
    // a soft sheen, not a mirror: under the office's white ceiling a clear coat turned the black glass grey
    top = new T.MeshPhysicalNodeMaterial({ map: t, roughness: 0.32, metalness: 0, specularIntensity: 0.5 });
    edge = new T.MeshPhysicalNodeMaterial({ color: 0x1a1a1e, roughness: 0.3, metalness: 0, specularIntensity: 0.6 });
    top.userData.keep = edge.userData.keep = true;
  }
  // the sides in plain glass, the top (+y, the third face) with its markings
  const m = new T.Mesh(new T.BoxGeometry(w, hh, d), [edge, edge, top, edge, edge, edge]);
  m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  m.castShadow = m.receiveShadow = true;
  m.userData = { keep: true, noNav: true };
  return m;
}

export { makeHob };
