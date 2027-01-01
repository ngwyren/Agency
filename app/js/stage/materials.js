/* Materials (cached and shared), simple shapes, canvas textures, and the fixes loaded models' materials need. */
import { T, sun, sunFall } from './core.js';

// polished concrete floor: the Blender-baked light shows as is (emissive), with soft large-scale mottling and a little
// roughness variation so reflections break up the way they do on a real poured floor
function bakedFloor(map, tint) {
  const F = T.TSL,
    m = new T.MeshStandardNodeMaterial({ color: 0x000000, emissive: tint, emissiveMap: map, metalness: 0.3, roughness: 0.34 });
  const p = F.positionWorld.xz,
    big = F.mx_fractal_noise_float(F.vec3(p.mul(0.22), 0), 3, 2, 0.5),
    fine = F.mx_noise_float(F.vec3(p.mul(6), 1.7));
  m.emissiveNode = F.materialEmissive.mul(F.float(1).add(big.mul(0.012)).add(fine.mul(0.006)));
  m.roughnessNode = F.clamp(F.float(0.34).add(big.mul(0.12)), 0.2, 0.55);
  return m;
}
/* ---------- materials and simple shapes ---------- */
const shared = new Set();
const mat = (() => {
  const cache = new Map();
  return (hex, o = {}) => {
    const k = hex + '|' + JSON.stringify(o);
    let m = cache.get(k);
    if (!m) {
      m = new T.MeshStandardMaterial(Object.assign({ color: hex, roughness: 0.82, metalness: 0 }, o));
      cache.set(k, m);
      shared.add(m);
    }
    return m;
  };
})();
const C = {
  plate: mat(0xf2f4f8, { roughness: 0.95 }),
  wall: mat(0xf8f9fb, { roughness: 0.9 }),
  white: mat(0xfbfcfd, { roughness: 0.55 }),
  light: mat(0xdde2ea, { roughness: 0.7 }),
  mid: mat(0xb3bccb, { roughness: 0.55 }),
  dark: mat(0x252c3d, { roughness: 0.45 }),
  glass: (() => {
    const m = new T.MeshStandardMaterial({
      color: 0xd9e5ff,
      transparent: true,
      opacity: 0.2,
      roughness: 0.1,
      metalness: 0,
      depthWrite: false,
      side: T.DoubleSide,
    });
    shared.add(m);
    return m;
  })(),
  hit: (() => {
    const m = new T.MeshBasicMaterial({ visible: false });
    shared.add(m);
    return m;
  })(),
};
function box(parent, w, hh, d, x, y, z, m, r = 0.02, ry = 0) {
  const rr = Math.min(r, w / 2 - 0.002, hh / 2 - 0.002, d / 2 - 0.002);
  const g = rr > 0.003 ? new T.RoundedBoxGeometry(w, hh, d, 2, rr) : new T.BoxGeometry(w, hh, d);
  const o = new T.Mesh(g, m);
  o.position.set(x, y, z);
  if (ry) o.rotation.y = ry;
  o.castShadow = o.receiveShadow = true;
  parent.add(o);
  return o;
}
function cyl(parent, rt, rb, hh, x, y, z, m, seg = 20) {
  const o = new T.Mesh(new T.CylinderGeometry(rt, rb, hh, seg), m);
  o.position.set(x, y, z);
  o.castShadow = o.receiveShadow = true;
  parent.add(o);
  return o;
}
function grp(parent, x, z, ry = 0, y = 0) {
  const g = new T.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  parent.add(g);
  return g;
}
function ctex(w, hh, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hh;
  const g = c.getContext('2d'),
    tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  const o = {
    c,
    g,
    tex,
    paint: (...a) => {
      g.clearRect(0, 0, w, hh);
      draw(g, w, hh, ...a);
      tex.needsUpdate = true;
    },
  };
  o.paint();
  return o;
}
const FONT = '"Be Vietnam Pro", system-ui, sans-serif';
function screenMesh(parent, w, hh, x, y, z) {
  const m = new T.Mesh(
    new T.PlaneGeometry(w, hh),
    new T.MeshStandardMaterial({ color: 0x0b1220, emissive: new T.Color(0x2a3a5c), emissiveIntensity: 0.6, roughness: 0.35 }),
  );
  m.position.set(x, y, z);
  m.userData.keep = true;
  parent.add(m);
  return m;
}
function hitBox(parent, list, id, x, z, w, d, hh = 1.7) {
  const o = new T.Mesh(new T.BoxGeometry(w, hh, d), C.hit);
  o.position.set(x, hh / 2, z);
  o.userData = { agent: id, keep: true, noNav: true };
  parent.add(o);
  list.push(o);
  return o;
}
/* Nearly every texture here is seen at a slant (desk tops, rugs, stone, book spines, the light baked onto the floor): plain
   mip-mapping then picks a mip small enough for the squashed direction and blurs the other one with it. 8x anisotropic
   filtering keeps the grain sharp along the view, for a few more texture reads on slanted pixels only. Set before a
   texture's first draw (the sampler is made from it then). */
const TEX_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap'],
  ANISO = 8;
function sharpTextures(root) {
  root.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material))
      if (m) for (const k of TEX_SLOTS) if (m[k] && m[k].isTexture && m[k].anisotropy < ANISO) m[k].anisotropy = ANISO;
  });
}
/* Furniture at rest. While the effects need motion vectors, three.js refreshes every object's data on every frame, moved or
   not: hundreds of parts that stand still, the largest share of the processor's work in a frame. It has a cheaper way for
   objects that do not move (compare what can change, send again only what did, and the values shared by all, such as the
   camera, once), which any material with nodes of its own, and motion vectors, turn off. Here it is turned back on, for
   materials whose nodes read only constants, pictures and positions. What a part's data depends on is all compared:
   where it and its copies stand, its material and pictures, its geometry, the lights, the shadow map's size.
   After a change a part is refreshed for two frames more: the copies' places of the frame before are sent a frame late,
   and motion vectors read them. Without that a moved copy would leave a trail for good. */
function atRest(mt) {
  if (!mt || !mt.isNodeMaterial || mt.userData.atRest) return;
  mt.userData.atRest = true;
  const make = mt.setupObserver;
  mt.setupObserver = function (builder) {
    const watch = make.call(this, builder),
      check = watch.needsRefresh,
      owed = new WeakMap();
    let all; // the library's word for a full refresh: its answer for an object it has not seen before, so the first one here
    watch.hasNode = false;
    watch.needsVelocity = () => false;
    watch.needsRefresh = (part, frame) => {
      const said = check.call(watch, part, frame);
      if (all === undefined) all = said;
      if (said === all) {
        owed.set(part, 2);
        return said;
      }
      const n = owed.get(part);
      if (!n) return said;
      owed.set(part, n - 1);
      return all;
    };
    return watch;
  };
}
// refractive glass, cut-outs and mirror-like tops, fixed the same way for a whole office file and for each streamed model
function prepMaterials(root) {
  sharpTextures(root);
  // refractive glass (transmission) samples what is behind it, and here that is the see-through canvas, so it shows as a black disc:
  // render glass as plain see-through glass instead, and anything else marked refractive (plant stems) as solid
  root.traverse(o => {
    if (o.isMesh)
      for (const m of [].concat(o.material))
        if (m && m.transmission > 0) {
          const c = m.color || { r: 1, g: 1, b: 1 },
            light = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.5;
          const glass = /glass|kính|kinh|crystal|clear/i.test(m.name || '') || (m.transmission >= 0.5 && !m.map && light);
          m.transmission = 0;
          m.clearcoat = 0;
          if (glass) Object.assign(m, { transparent: true, opacity: 0.28, depthWrite: false, roughness: 0.08, metalness: 0 });
          m.needsUpdate = true;
        }
  });
  // cut-outs (leaf cards, the Embody's mesh back, woven rattan) arrive as see-through "blend" materials, which skip the depth
  // buffer, so the chair shows what is behind it like an x-ray: draw them solid with a sharp cut-out edge (real glass keeps its blend)
  root.traverse(o => {
    if (o.isMesh)
      for (const m of [].concat(o.material))
        if (m && m.transparent && !(m.opacity < 0.9) && !/glass|kính|kinh|crystal|clear|window|flute/i.test(m.name || '')) {
          const cut = m.map && !/jpe?g/i.test((m.map.userData && m.map.userData.mimeType) || ''); // a JPEG has no alpha to cut with
          Object.assign(m, { transparent: false, depthWrite: true, alphaTest: cut ? 0.5 : 0 });
          m.needsUpdate = true;
        }
  });
}
// mirror-like dark or metal tops reflect the bright studio probe as hard white blobs: give every opaque surface at least a satin finish
// (dark is measured on the colour times its texture, since BlenderKit models keep the colour in the map)
const texLum = new WeakMap(), // by picture (texture.source): a texture and its clones show the same one
  lumCanvas = document.createElement('canvas');
lumCanvas.width = lumCanvas.height = 8;
// how bright a picture is overall (1: white): drawn 8 pixels across, and those averaged
const lumOfPicture = im => {
  try {
    const x = lumCanvas.getContext('2d', { willReadFrequently: true });
    x.clearRect(0, 0, 8, 8);
    x.drawImage(im, 0, 0, 8, 8);
    const d = x.getImageData(0, 0, 8, 8).data,
      lin = u => ((u /= 255) <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
    return s / 64;
  } catch (e) {
    return 1;
  }
};
const lumOf = t => {
  if (!t) return 1;
  if (texLum.has(t.source)) return texLum.get(t.source); // asked first: a streamed picture is let go once the GPU has it (stream.js)
  if (!t.image || !t.image.width) return 1;
  const v = lumOfPicture(t.image);
  texLum.set(t.source, v);
  return v;
};
// a texture's brightness taken ahead of time from a small copy of its picture (office.js has one made away from the main
// thread, so the full picture need not be drawn and read back here)
function lumFrom(t, small) {
  texLum.set(t.source, lumOfPicture(small));
}
function tameMaterials(root, skip) {
  const tamed = new Set();
  root.traverse(o => {
    if (!o.isMesh || (skip && skip.has(o))) return;
    for (const m of [].concat(o.material)) {
      if (!m || tamed.has(m) || m.transparent || !m.color || m.roughness == null) continue;
      tamed.add(m);
      const c = m.color,
        lum = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) * lumOf(m.map);
      const dark = lum < 0.12,
        metal = (m.metalness || 0) > 0.5; // bright metal (chrome, silver) keeps its shine
      if (dark && m.roughnessMap) {
        m.roughnessMap = null;
        m.roughness = 0.55;
        m.needsUpdate = true;
      } // a map can still hold mirror-smooth texels
      else if (!metal || dark) m.roughness = Math.max(m.roughness, dark ? 0.5 : m.roughnessMap ? m.roughness : 0.3);
    }
  });
}

/* The live shadow over a surface with light baked in: it is in nobody's shadow map, so it needs none of the sun's normal
   bias (that pushes where it looks up the shadow ~2 cm off the surface, against acne on things that shade themselves):
   without it a caster wheel's shadow meets the wheel on the floor instead of starting a few centimetres away. And only a
   side that faces the sun can be in a shadow: the walls are in nobody's shadow map either, so a window's frame used to
   throw its shadow through the wall onto the inside. */
/* The studio's floor and walls take the sun's shadow in their own pixels: their light is baked, so all a shadow does is
   pull the finished colour towards `tint`. A see-through layer over them did the same and drew the biggest surfaces of the
   picture twice. `ground` is the finished colour; a material without one shows its colorNode. */
function catchShadows(mesh, tint, amount, ground = null) {
  const F = T.TSL,
    m = mesh.material;
  class Caught extends T.LightingModel {
    constructor() {
      super();
      this.lit = F.float(1).toVar();
    }
    direct({ lightNode }, { renderer }) {
      // (switched off on a machine that cannot keep up, a light still has the node of its shadow, with nothing in it)
      if (lightNode.shadowNode && renderer.shadowMap.enabled) this.lit.mulAssign(F.vec3(lightNode.shadowNode).r);
    }
    finish({ context }) {
      const faces = F.step(F.dot(F.normalWorld, F.vec3(sunFall.x, sunFall.y, sunFall.z)), -0.02);
      const shade = this.lit.oneMinus().mul(faces).mul(amount);
      context.outgoingLight.rgb.assign(F.mix(ground || F.diffuseColor.rgb, F.color(tint), shade));
    }
  }
  m.lights = true;
  m.setupLightingModel = () => new Caught();
  m.setupEnvironment = () => null;
  m.receivedShadowPositionNode = F.positionWorld.sub(
    F.normalWorld.mul(F.reference('normalBias', 'float', sun.shadow).sub(0.004)),
  );
  mesh.receiveShadow = true;
}
function shadowCatcher(color, opacity) {
  const F = T.TSL,
    // A vertical wall shares the plane of its shadow receiver. A tiny depth
    // bias keeps it stable when orbiting without writing over the opaque wall.
    m = new T.ShadowNodeMaterial({
      color,
      opacity,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetUnits: -2,
    });
  m.receivedShadowPositionNode = F.positionWorld.sub(
    F.normalWorld.mul(F.reference('normalBias', 'float', sun.shadow).sub(0.002)), // 2 mm left, for the catcher's own lift
  );
  m.opacityNode = F.step(F.dot(F.normalWorld, F.vec3(sunFall.x, sunFall.y, sunFall.z)), -0.02).mul(opacity);
  return m;
}

export {
  atRest,
  C,
  FONT,
  bakedFloor,
  catchShadows,
  box,
  ctex,
  cyl,
  grp,
  hitBox,
  lumFrom,
  mat,
  prepMaterials,
  screenMesh,
  shadowCatcher,
  shared,
  tameMaterials,
};
