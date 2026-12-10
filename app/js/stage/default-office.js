/* The built-in office, drawn from boxes, used until a real office model loads. */
import { G, T, seeded } from './core.js';
import { mergeStatic } from './geometry.js';
import { C, box, chair, ctex, cyl, grp, hitBox, mat, plant, screenMesh } from './materials.js';
import { TEAM, WHO } from '../team/team.js';

function buildDefault() {
  const root = new T.Group();
  root.name = 'Văn phòng mặc định';
  const anchors = {},
    pois = [],
    zones = [],
    screens = {},
    hits = [],
    boards = [];
  const rnd = seeded(11);
  box(root, 22.6, 0.3, 16.6, 0, -0.15, 0, C.plate, 0.1);
  const grid = ctex(256, 256, (g, w, hh) => {
    g.fillStyle = '#f7f9fc';
    g.fillRect(0, 0, w, hh);
    g.fillStyle = '#e4e9f1';
    g.fillRect(0, 0, w, 2);
    g.fillRect(0, 0, 2, hh);
    g.fillRect(0, hh / 2 - 1, w, 2);
    g.fillRect(w / 2 - 1, 0, 2, hh);
  });
  grid.tex.wrapS = grid.tex.wrapT = T.RepeatWrapping;
  grid.tex.repeat.set(22.4 / 2, 16.4 / 2);
  grid.tex.offset.set(0.4, 0.4); // floor lines fall on whole metres, the layout grid
  const floor = new T.Mesh(new T.PlaneGeometry(22.4, 16.4), new T.MeshStandardMaterial({ map: grid.tex, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.003;
  floor.receiveShadow = true;
  root.add(floor);
  const shade = ctex(256, 256, (g, w, hh) => {
    const gr = g.createRadialGradient(w / 2, hh / 2, 8, w / 2, hh / 2, w / 2);
    gr.addColorStop(0, 'rgba(36,48,90,.26)');
    gr.addColorStop(0.62, 'rgba(36,48,90,.1)');
    gr.addColorStop(1, 'rgba(36,48,90,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, hh);
  });
  const ground = new T.Mesh(
    new T.PlaneGeometry(36, 28),
    new T.MeshBasicMaterial({ map: shade.tex, transparent: true, depthWrite: false }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.9;
  ground.renderOrder = -2;
  ground.userData = { keep: true, noNav: true };
  root.add(ground);
  box(root, 0.3, 3, 16.6, -11.15, 1.5, 0, C.wall, 0.04);
  box(root, 22.3, 3, 0.3, 0.15, 1.5, -8.15, C.wall, 0.04);
  zones.push(
    { key: 'meet', label: 'Phòng họp', x: -8.2, y: 0.3, z: -2.2, color: '#2f5bff' },
    { key: 'staff', label: 'Khu nhân viên', x: 1.0, y: 0.3, z: 1.4, color: '#2f5bff' },
    { key: 'dir', label: 'Khu Giám đốc', x: 9.3, y: 0.3, z: 2.6, color: '#2f5bff' },
    { key: 'you', label: 'Bàn duyệt của bạn', x: -8.1, y: 0.3, z: 3.7, color: '#f2a600' },
    { key: 'pantry', label: 'Pantry', x: 9.3, y: 0.3, z: 7.9, color: '#98a2b5' },
    { key: 'lounge', label: 'Góc nghỉ', x: -8.55, y: 0.3, z: 7.9, color: '#98a2b5' },
  );
  // staff desks in two rows, back to back: the back row sits on the +Z side facing -Z, the front row is turned round and faces +Z
  // each desk fills two grid cells: back row flush to the back wall, front row three cells in front of it
  const DESK = { Tommy: [-1, -7.5], CJ: [1, -7.5], Niko: [3, -7.5], Franklin: [-1, -4.5], Jason: [1, -4.5], Trevor: [3, -4.5] };
  for (const [id, [x, z]] of Object.entries(DESK)) {
    const front = z > -6,
      g = grp(root, x, z, front ? Math.PI : 0);
    box(g, 1.4, 0.04, 0.72, 0, 0.74, 0, C.white, 0.012);
    for (const sx of [-0.66, 0.66]) box(g, 0.04, 0.72, 0.66, sx, 0.36, 0, C.light, 0.01);
    box(g, 1.28, 0.32, 0.02, 0, 0.5, -0.32, C.light, 0.005);
    box(g, 0.22, 0.012, 0.14, 0, 0.766, -0.18, C.mid, 0.004);
    cyl(g, 0.014, 0.014, 0.2, 0, 0.86, -0.2, C.mid, 10);
    box(g, 0.66, 0.4, 0.03, 0, 1.08, -0.215, C.dark, 0.012);
    screens[id] = screenMesh(g, 0.6, 0.34, 0, 1.08, -0.198);
    box(g, 0.38, 0.014, 0.13, 0, 0.767, 0.1, C.light, 0.004);
    box(g, 0.06, 0.02, 0.1, 0.3, 0.768, 0.12, C.light, 0.008);
    cyl(g, 0.038, 0.034, 0.1, -0.5, 0.81, 0.05, mat(WHO[id].hue), 14);
    if (rnd() < 0.5) plant(g, 0.55, -0.2, 0.33, 0.76, rnd);
    chair(g, 0, 0.72, Math.PI);
    anchors['SEAT_' + id] = front ? { x, z: z - 0.72, yaw: 0, sit: true } : { x, z: z + 0.72, yaw: Math.PI, sit: true };
    hitBox(g, hits, id, 0, 0.3, 1.6, 1.8);
  }
  // Michael: a larger desk facing the team
  {
    const g = grp(root, 8.7, -3.0, Math.PI / 2);
    box(g, 1.9, 0.05, 0.85, 0, 0.75, 0, C.white, 0.015);
    for (const sx of [-0.9, 0.9]) box(g, 0.05, 0.73, 0.78, sx, 0.365, 0, C.light, 0.01);
    box(g, 1.8, 0.34, 0.02, 0, 0.52, -0.39, C.light, 0.005);
    for (const mx of [-0.36, 0.36]) {
      box(g, 0.2, 0.012, 0.14, mx, 0.78, -0.2, C.mid, 0.004);
      cyl(g, 0.014, 0.014, 0.2, mx, 0.87, -0.22, C.mid, 10);
      box(g, 0.62, 0.38, 0.03, mx, 1.09, -0.235, C.dark, 0.012);
    }
    screens.Michael = screenMesh(g, 0.56, 0.32, -0.36, 1.09, -0.218);
    const s2 = screenMesh(g, 0.56, 0.32, 0.36, 1.09, -0.218);
    s2.material.dispose();
    s2.material = screens.Michael.material;
    box(g, 0.4, 0.014, 0.13, 0, 0.776, 0.1, C.light, 0.004);
    chair(g, 0, 0.8, Math.PI, C.chairDark, true);
    plant(g, -0.75, -0.25, 0.3, 0.775, rnd);
    anchors.SEAT_Daniel = { x: 9.5, z: -3.0, yaw: -Math.PI / 2, sit: true };
    hitBox(g, hits, 'Michael', 0, 0.3, 2.1, 1.9);
    box(root, 0.5, 0.7, 1.7, 10.72, 0.35, -3.0, C.white, 0.02);
    for (let i = 0; i < 4; i++) box(root, 0.26, 0.3, 0.05, 10.72, 0.85, -3.6 + i * 0.4, mat(TEAM[i + 1].hue), 0.01);
  }
  // your approval desk
  {
    const g = grp(root, -8.0, 1.6);
    box(g, 1.8, 0.045, 0.9, 0, 0.74, 0, C.white, 0.015);
    for (const sx of [-0.86, 0.86]) box(g, 0.045, 0.72, 0.8, sx, 0.36, 0, C.light, 0.01);
    box(g, 0.22, 0.012, 0.14, 0, 0.766, -0.25, C.mid, 0.004);
    cyl(g, 0.014, 0.014, 0.2, 0, 0.86, -0.27, C.mid, 10);
    box(g, 0.66, 0.4, 0.03, 0, 1.08, -0.285, C.dark, 0.012);
    screens.You = screenMesh(g, 0.6, 0.34, 0, 1.08, -0.268);
    box(g, 0.38, 0.014, 0.13, 0, 0.767, 0.05, C.light, 0.004);
    box(g, 0.3, 0.03, 0.38, 0.55, 0.78, -0.05, C.mid, 0.008);
    G.trayPos = new T.Vector3(-8.0 + 0.55, 0.8, 1.6 - 0.05);
    chair(g, 0, 0.75, Math.PI);
    anchors.SEAT_You = { x: -8.0, z: 2.35, yaw: Math.PI, sit: true };
    anchors.STAND_Report = { x: -6.75, z: 2.45, yaw: -Math.PI / 2, sit: false };
    hitBox(g, hits, 'You', 0, 0.35, 2.0, 2.0);
    box(root, 0.36, 1.9, 1.7, -10.82, 0.95, 2.2, C.white, 0.02);
    for (let r = 0; r < 3; r++)
      for (let i = 0; i < 5; i++)
        box(root, 0.26, 0.32, 0.07, -10.75, 0.45 + r * 0.55, 1.55 + i * 0.3, mat(TEAM[(i + r) % 7].hue), 0.01);
  }
  // meeting room
  {
    box(root, 5.6, 2.6, 0.03, -8.2, 1.3, -2.2, C.glass, 0);
    box(root, 0.03, 2.6, 4.5, -5.4, 1.3, -5.75, C.glass, 0);
    for (const [x, z] of [
      [-5.4, -2.2],
      [-5.4, -3.5],
      [-11.0, -2.2],
      [-5.4, -8.0],
    ])
      box(root, 0.07, 2.62, 0.07, x, 1.31, z, C.white, 0.01);
    const edge = new T.LineBasicMaterial({ color: 0x2f5bff, transparent: true, opacity: 0.55 });
    const seg = [
      [-11.0, 2.6, -2.2, -5.4, 2.6, -2.2],
      [-11.0, 0.02, -2.2, -5.4, 0.02, -2.2],
      [-5.4, 2.6, -3.5, -5.4, 2.6, -8.0],
      [-5.4, 0.02, -3.5, -5.4, 0.02, -8.0],
    ].flatMap(([a, b, c, d, e, f]) => [new T.Vector3(a, b, c), new T.Vector3(d, e, f)]);
    root.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(seg), edge));
    box(root, 3.2, 0.06, 1.5, -8.0, 0.74, -5.0, C.white, 0.03);
    for (const x of [-9.1, -6.9]) {
      cyl(root, 0.07, 0.07, 0.7, x, 0.36, -5.0, C.light, 12);
      cyl(root, 0.3, 0.3, 0.03, x, 0.015, -5.0, C.light, 20);
    }
    for (const x of [-9.241, -8.416, -7.59, -6.765]) {
      chair(root, x, -6.225, 0);
      chair(root, x, -3.775, Math.PI);
    }
    chair(root, -6.009, -5.0, -Math.PI / 2, C.chairDark, true);
    anchors.MEET_Daniel = { x: -6.009, z: -5.0, yaw: -Math.PI / 2, sit: true };
    const M = {
      Tommy: [-6.765, -6.225, 0],
      CJ: [-7.59, -6.225, 0],
      Niko: [-8.416, -6.225, 0],
      Franklin: [-6.765, -3.775, Math.PI],
      Jason: [-7.59, -3.775, Math.PI],
      Trevor: [-8.416, -3.775, Math.PI],
    };
    for (const [id, [x, z, yaw]] of Object.entries(M)) anchors['MEET_' + id] = { x, z, yaw, sit: true };
    plant(root, -10.5, -7.5, 1, 0, rnd);
  }
  // lounge and pantry
  box(root, 0.9, 0.42, 2.4, -10.3, 0.21, 6.2, C.sofa, 0.09);
  box(root, 0.22, 0.55, 2.4, -10.7, 0.6, 6.2, C.sofa, 0.08);
  for (const z of [4.95, 7.45]) box(root, 0.9, 0.55, 0.2, -10.3, 0.3, z, C.sofa, 0.07);
  box(root, 0.8, 0.05, 1.2, -9.05, 0.4, 6.2, C.white, 0.02);
  cyl(root, 0.05, 0.05, 0.38, -9.05, 0.19, 6.2, C.mid, 10);
  box(root, 0.6, 0.9, 2.6, 10.7, 0.45, 6.5, C.white, 0.03);
  box(root, 0.3, 0.4, 0.3, 10.75, 1.1, 5.6, C.dark, 0.03);
  box(root, 0.7, 1.9, 0.7, 10.65, 0.95, 4.75, C.light, 0.03);
  cyl(root, 0.4, 0.4, 0.04, 8.6, 0.74, 6.5, C.white, 24);
  cyl(root, 0.05, 0.05, 0.72, 8.6, 0.37, 6.5, C.mid, 10);
  for (const [x, z] of [
    [-4.95, -7.55],
    [7.3, -7.55],
    [10.75, -7.55],
    [10.75, 3.3],
    [-4.9, 3.2],
    [6.6, 7.6],
  ])
    plant(root, x, z, 1, 0, rnd);
  pois.push(
    { key: 'coffee', x: 9.9, z: 5.9, yaw: Math.PI / 2 },
    { key: 'coffee', x: 9.9, z: 7.0, yaw: Math.PI / 2 },
    { key: 'lounge', x: -8.7, z: 5.5, yaw: -Math.PI / 2 },
    { key: 'table', x: 8.0, z: 6.0, yaw: Math.PI / 2 },
  );
  mergeStatic(root);
  return { root, anchors, pois, zones, screens, hits, boards, name: 'Văn phòng mặc định', custom: false };
}

export { buildDefault };
