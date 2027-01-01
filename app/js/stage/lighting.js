/* Sun, fill and sky light; soft shadows from a shadow map fitted to the view; the studio light probe for real furniture. */
import { clamp } from '../lib/util.js';
import { G, T, camera, fill, hemi, renderer, scene, sun, sunFall } from './core.js';
import { gfxCalm } from './graphics.js';
import { wake } from './loop.js';

/* Soft shadow edges without grain. three's PCF takes 5 taps turned by a per-pixel noise and leaves the grain for TAA to
   average: on Low (no TAA) and while the camera moves it shows as speckled shadow edges. These taps sit on a fixed
   sunflower disk instead, each a hardware 2x2 comparison, with no noise at all. The disk is SHADOW_SOFT texels in radius
   (SHADOW_WIDE in the cobalt look); fitShadow keeps texels small where you look.
   Sixteen taps lay too far apart on the wide disk, and its edges came out in faint steps. There are 28 now, but most
   pixels are wholly lit or wholly in shadow: PROBES of them, spread over the disk, are read first, and only where those
   disagree (the soft edge itself) are the others read too. So an edge is smoother and the rest of the picture cheaper. */
const SHADOW_SOFT = 2.2,
  SHADOW_WIDE = 6.2,
  PROBES = 12,
  SHADOW_TAPS = (() => {
    const left = Array.from({ length: 28 }, (_, i) => {
      const r = Math.sqrt((i + 0.5) / 28),
        a = i * 2.399963 + 0.4;
      return [Math.cos(a) * r, Math.sin(a) * r];
    });
    // in an order where the first few already cover the whole disk: each next tap is the one furthest from those taken
    const out = [left.pop()],
      far = p => Math.min(...out.map(q => Math.hypot(p[0] - q[0], p[1] - q[1])));
    while (left.length) {
      const next = left.reduce((a, b) => (far(b) > far(a) ? b : a));
      out.push(...left.splice(left.indexOf(next), 1));
    }
    return out;
  })();
// (in the group of values shared by every object, so furniture at rest hears of a change too: see atRest in materials.js)
const shadowSpread = T.TSL.uniform(new T.Vector2(SHADOW_SOFT / 2048, SHADOW_SOFT / 2048)).setGroup(T.TSL.renderGroup);
/* What a shadow keeps of the sun, by colour. Sky and probe alone left the shadows on the white desks grey, where the ones on
   the floor beside them are a clear blue. (No red: the floor and walls read the red as the whole answer, catchShadows in materials.js.) */
const shadowTint = T.TSL.uniform(new T.Vector3()).setGroup(T.TSL.renderGroup);
sun.shadow.filterNode = T.TSL.Fn(({ depthTexture, shadowCoord }) => {
  const F = T.TSL,
    read = taps =>
      taps
        .map(([x, y]) => F.texture(depthTexture, shadowCoord.xy.add(F.vec2(x, y).mul(shadowSpread))).compare(shadowCoord.z))
        .reduce((a, b) => a.add(b));
  // The side turned from the sun gets none of its light whatever the map says, so nothing is read for it.
  const lit = F.float(0).toVar();
  F.If(F.normalWorld.dot(F.vec3(sunFall.x, sunFall.y, sunFall.z)).lessThan(0), () => {
    const probes = F.float(read(SHADOW_TAPS.slice(0, PROBES))).toVar();
    lit.assign(probes.div(PROBES));
    F.If(probes.greaterThan(0.001).and(probes.lessThan(PROBES - 0.001)), () => {
      lit.assign(probes.add(read(SHADOW_TAPS.slice(PROBES))).div(SHADOW_TAPS.length));
    });
  });
  return F.vec3(lit).add(shadowTint.mul(lit.oneMinus()));
});
// studio light probe for real-furniture offices: a bright room with soft light panels, prefiltered once (like a game's reflection probe)
let envTex = null;
function studioEnv() {
  if (envTex) return envTex;
  const room = new T.Scene(),
    box = new T.BoxGeometry(1, 1, 1);
  const shell = new T.Mesh(box, new T.MeshBasicMaterial({ color: 0xc9ccd2, side: T.BackSide }));
  shell.scale.set(30, 14, 30);
  shell.position.y = 6;
  room.add(shell);
  const panel = (x, y, z, sx, sy, sz, k) => {
    const m = new T.Mesh(box, new T.MeshBasicMaterial({ color: new T.Color(1, 1, 1).multiplyScalar(k) }));
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    room.add(m);
  };
  panel(0, 12.8, 0, 14, 0.2, 14, 2.2);
  panel(-14.6, 6, 0, 0.2, 6, 18, 3.2);
  panel(14.6, 6, 0, 0.2, 6, 18, 1.6);
  panel(0, 6, -14.6, 18, 6, 0.2, 2.6);
  panel(0, 6, 14.6, 18, 6, 0.2, 1.4);
  const pm = new T.PMREMGenerator(renderer);
  envTex = pm.fromScene(room, 0.035).texture;
  pm.dispose();
  room.traverse(o => {
    if (o.material) o.material.dispose();
  });
  box.dispose();
  return envTex;
}
function lookFor(custom) {
  // real furniture: image-based light and filmic AgX colour, like the Blender render.
  // The sky and the probe were turned down (hemi 0.55 to 0.33, probe 0.85 to 0.64, fill 0.25 to 0.15) and the sun up
  // (2.6 to 3): light from every side at once had left the crewmates and furniture evenly lit, so they read as flat.
  // Compared on the same frame, the beans now show their roundness and a brighter top, colours are a little richer, and
  // the floor and walls (baked, so they keep their own light) stay as bright as before. Turning the sky down further
  // made the room murky.
  scene.environment = custom ? studioEnv() : null;
  sun.color.set(G.cobalt ? 0xfffbf5 : 0xfff0dc);
  hemi.color.set(G.cobalt ? 0xc3e6ff : 0xf0f4ff);
  // The studio's floor is white and lit, but its light is baked, so it lit nothing: every side turned from the sun fell to
  // grey, white suits first. Its bounce comes back as the ground's share of the sky light, brighter than white can be
  // picked (linear values). Tops see none of it, so shapes keep their light and shade.
  if (G.cobalt) hemi.groundColor.setRGB(1.5, 1.8, 2.2);
  else hemi.groundColor.set(0xd4dae6);
  shadowTint.value.set(0, G.cobalt ? 0.03 : 0, G.cobalt ? 0.17 : 0);
  fill.color.set(G.cobalt ? 0x98c5ff : 0xe4ebff);
  shadowSpread.value.setScalar((G.cobalt ? SHADOW_WIDE : SHADOW_SOFT) / sun.shadow.mapSize.x);
  if (G.cobalt) {
    scene.environmentIntensity = 0.3;
    renderer.toneMapping = T.NeutralToneMapping;
    renderer.toneMappingExposure = 1.15;
    hemi.intensity = 0.53;
    sun.intensity = 3.48;
    fill.intensity = 0.54;
    return;
  }
  scene.environmentIntensity = custom ? 0.64 : 1;
  renderer.toneMapping = custom ? T.AgXToneMapping : T.NeutralToneMapping;
  renderer.toneMappingExposure = custom ? 1.25 : 1;
  hemi.intensity = custom ? 0.33 : 1.45;
  sun.intensity = custom ? 3 : 2.35;
  fill.intensity = custom ? 0.15 : 0.55;
}
function fitLights() {
  const c = G.center,
    r = G.radius;
  // the sun ~52 degrees up (it was ~68, nearly overhead): shadows fall clear of what casts them, so desks and people stand
  // on the floor with visible shape instead of hiding their shadow underneath, as in most isometric games
  const sd = r * 1.6 + 8;
  sun.position.set(c.x, G.floorY, c.z).addScaledVector(sunFall, -sd);
  sun.target.position.copy(c);
  const sc = sun.shadow.camera,
    e = r * 1.12 + 2;
  sc.left = -e;
  sc.right = e;
  sc.top = e;
  sc.bottom = -e;
  sc.near = 0.5;
  sc.far = r * 5 + 40;
  sc.updateProjectionMatrix();
  fill.position.set(c.x + r, G.floorY + r, c.z - r * 0.4);
  fill.target.position.copy(c);
  shadowFit.full = e;
  shadowFit.key = '';
}
/* The sun's shadow map covers only what is on screen. Zoomed out that is the whole office, as before; zoomed in to a desk
   the same 2048/4096 texels cover a few metres, so shadows get several times sharper. A caster and the shadow it throws
   share the same spot in the light's view, so fitting the receivers in view (floor to head height) covers their casters.
   Like a game's shadow cascade, the size moves in 12% steps and the window slides in whole texels: when the camera pans,
   each texel keeps sampling the same place, so shadow edges hold still instead of crawling. */
const shadowFit = { full: 20, key: '', inv: new T.Matrix4(), w: 0, h: 0, movedAt: 0, refitAt: 0, sharp: false };
const fitO = new T.Vector3(),
  fitD = new T.Vector3(),
  fitP = new T.Vector3(),
  camSeen = new T.Matrix4(), // the view the shadow frame was last fitted to
  lensSeen = new T.Matrix4();
/* The sun's shadow map is drawn about 30 times a second, as games do, not every frame (on a 120 or 144 Hz screen that would be
   four times as often): its casters are the whole office, near a million triangles, and what moves in it are the people, a
   few millimetres a frame. While they only breathe and type (`lively` false), 16 times a second is plenty. A new shadow
   frame (the camera moved) is drawn at once, so shadows never slide against the room. */
sun.shadow.autoUpdate = false;
let shadowAt = 0;
function fitShadow(lively = true) {
  if (!G.office || !renderer.shadowMap.enabled) return;
  const t = performance.now();
  if (t - shadowAt > (lively ? 30 : 60)) {
    shadowAt = t;
    sun.shadow.needsUpdate = true;
  }
  const sc = sun.shadow.camera,
    full = shadowFit.full,
    n = sun.shadow.mapSize.x;
  camera.updateMatrixWorld();
  // nothing to fit while the view holds still and has had its sharpening (a new office or map size clears the key). `sharp`
  // says it had: after a stall the first frame can come later than this, and the wide, blurred window used to stay
  const moved = !camSeen.equals(camera.matrixWorld) || !lensSeen.equals(camera.projectionMatrix);
  if (!moved && shadowFit.key && shadowFit.sharp && t - shadowFit.movedAt > 600) return;
  sc.position.copy(sun.position);
  sc.lookAt(sun.target.position);
  sc.updateMatrixWorld(true); // as three places it at render
  shadowFit.inv.copy(sc.matrixWorld).invert();
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const u of [-1, 1])
    for (const v of [-1, 1]) {
      fitO.set(u, v, -1).unproject(camera);
      fitD.set(u, v, 1).unproject(camera).sub(fitO);
      for (const hgt of [0, 2.8]) {
        if (Math.abs(fitD.y) < 1e-6) continue;
        const t = (G.floorY + hgt - fitO.y) / fitD.y;
        fitP.copy(fitO).addScaledVector(fitD, t).applyMatrix4(shadowFit.inv);
        x0 = Math.min(x0, fitP.x);
        x1 = Math.max(x1, fitP.x);
        y0 = Math.min(y0, fitP.y);
        y1 = Math.max(y1, fitP.y);
      }
    }
  if (!(x1 > x0)) return;
  const step = s => Math.min(2 * full, 6 * Math.pow(1.12, Math.ceil(Math.log(Math.max(6, s) / 6) / Math.log(1.12))));
  let w = step(x1 - x0 + 1.2),
    hh = step(y1 - y0 + 1.2);
  // grow at once (nothing on screen may fall outside), but sharpen only once the view holds still for a moment: one clean
  // step instead of shadow edges swimming through every zoom step of a gesture
  const now = performance.now();
  if (moved) {
    camSeen.copy(camera.matrixWorld);
    lensSeen.copy(camera.projectionMatrix);
    shadowFit.movedAt = now;
    shadowFit.sharp = false;
  }
  if (now - shadowFit.movedAt < 400) wake(400); // be around to sharpen when it settles
  if (now - shadowFit.movedAt < 180 && shadowFit.w) {
    // While the view moves inside the window it has, the window stays: zooming in needs no new one at all. (It used to be
    // centred on the view again every frame, and each time the whole shadow map was drawn again.) Out of the office there
    // is nothing to cover.
    const inside = (a, b, lo, hi) => Math.max(a - 0.3, -full) >= lo - 1e-4 && Math.min(b + 0.3, full) <= hi + 1e-4;
    if (shadowFit.key && inside(x0, x1, sc.left, sc.right) && inside(y0, y1, sc.bottom, sc.top)) return;
    // zooming out: room for the next frames too, so a new window every few frames rather than every one
    w = w > shadowFit.w ? step(w * 1.35) : shadowFit.w;
    hh = hh > shadowFit.h ? step(hh * 1.35) : shadowFit.h;
  } else shadowFit.sharp = true;
  const tw = w / n,
    th = hh / n;
  let cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2;
  cx = clamp(cx, -full + w / 2, full - w / 2);
  cy = clamp(cy, -full + hh / 2, full - hh / 2); // never past the office
  if (w >= 2 * full) cx = 0;
  if (hh >= 2 * full) cy = 0;
  cx = Math.round(cx / tw) * tw;
  cy = Math.round(cy / th) * th;
  const key = [cx, cy, w, hh, n].map(x => x.toFixed(5)).join();
  if (key === shadowFit.key) return;
  shadowFit.key = key;
  shadowFit.w = w;
  shadowFit.h = hh;
  shadowFit.refitAt = now;
  sc.left = cx - w / 2;
  sc.right = cx + w / 2;
  sc.bottom = cy - hh / 2;
  sc.top = cy + hh / 2;
  sc.updateProjectionMatrix();
  sun.shadow.needsUpdate = true;
  // receivers are pushed out along their normal by ~2 texels, against acne; never under 2 cm, since the casters are the
  // coarse stand-ins (within 12 mm of the drawn furniture) and a tighter bias would let them shade the real surface
  sun.shadow.normalBias = Math.max(0.02, 2 * Math.max(tw, th));
}
const SHADOW_LAYER = 2;
sun.shadow.camera.layers.enable(SHADOW_LAYER); // the sun sees ordinary objects (layer 0) plus the shadow stand-ins
function setShadows(on) {
  renderer.shadowMap.enabled = on;
  sun.shadow.needsUpdate = true;
  gfxCalm();
  scene.traverse(o => {
    if (o.material)
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => {
        m.needsUpdate = true;
        if (m.isShadowMaterial || m.isShadowNodeMaterial) o.visible = on;
      });
  });
  wake();
} // a shadow catcher (offices other than the studio) has nothing to show, and does not compile, without shadows

/* The sun's shadow map size (2048, or 4096 on High). This three.js draws the map into a depth-only target that takes its
   size from its depth texture, and RenderTarget.setSize leaves that texture alone: a new mapSize alone drew a 4096 map into
   one corner of the old 2048 texture, and High chosen while the app ran lost nearly all its shadows. */
function setShadowMapSize(n) {
  sun.shadow.mapSize.set(n, n); // the refit (key cleared below) draws the new map
  shadowSpread.value.setScalar((G.cobalt ? SHADOW_WIDE : SHADOW_SOFT) / n);
  shadowFit.key = '';
  const rt = sun.shadow.map,
    im = rt && rt.depthTexture && rt.depthTexture.image;
  if (im && (im.width !== n || im.height !== n)) {
    im.width = n;
    im.height = n;
    rt.setSize(n, n);
    rt.depthTexture.needsUpdate = true;
  }
}

export { SHADOW_LAYER, fitLights, fitShadow, lookFor, setShadowMapSize, setShadows, shadowFit, studioEnv };
