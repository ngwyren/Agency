// Film kit: soft light by averaging many renders per frame, glossy blocks with raised type.
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { TTFLoader } from './ttf.js';
import { Font } from 'three/addons/loaders/FontLoader.js';
export const W = 1080, H = 1920;
export const COL = { cobalt: '#1238d6', deep: '#0a1f8f', white: '#ffffff', ink: '#0f2a9c', orange: '#ff7a1a', floor: '#f3f6ff' };
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const prog = (t, a, b) => clamp((t - a) / (b - a));
export const smooth = k => k * k * k * (k * (6 * k - 15) + 10);
export const out = k => 1 - Math.pow(1 - k, 4);
export const back = (k, s = 1.4) => 1 + (s + 1) * Math.pow(k - 1, 3) + s * Math.pow(k - 1, 2);
export const spring = (t, f = 2.2, d = 5) => (t <= 0 ? 0 : 1 - Math.exp(-d * t) * Math.cos(2 * Math.PI * f * t));
export const hash = i => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

// pictures a film needs before its first frame: asked for when the film's file is read, waited for before the kit is handed over.
// A picture that cannot be found leaves `image` empty, so the film can draw something plain in its place.
const waiting = [];
export const picture = (url) => {
  const p = { image: null }, im = new globalThis.Image();
  waiting.push(new Promise((ok) => { im.onload = () => { p.image = im; ok(); }; im.onerror = () => ok(); im.src = url; }));
  return p;
};

export async function makeKit(fontUrl) {
  const r = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  r.setSize(W, H, false);
  r.shadowMap.enabled = true;
  r.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  scene.background = new T.Color('#e9f0ff'); scene.fog = new T.Fog('#e9f0ff', 26, 60);
  // studio light: soft boxes for the reflections
  const env = new T.Scene();
  env.background = new T.Color('#3f63e0');
  const card = (w, h, x, y, z, c, k) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
  };
  card(9, 5, 0, 9, 1, '#ffffff', 7); card(3, 9, -9, 3, 4, '#ffffff', 5); card(2, 8, 9, 3, 3, '#dfe8ff', 4);
  card(14, 3, 0, 5, 11, '#ffffff', 1.1); card(30, 30, 0, -8, 0, '#eef2ff', 0.9);
  const pm = new T.PMREMGenerator(r);
  const envMap = pm.fromScene(env, 0.02).texture;
  const cam = new T.PerspectiveCamera(26, W / H, 0.5, 80);
  const light = (k, c, size) => {
    const l = new T.DirectionalLight(c, k);
    l.castShadow = true; l.shadow.mapSize.set(1024, 1024);
    Object.assign(l.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 1, far: 50 });
    l.shadow.bias = -0.0003; l.shadow.normalBias = 0.02; l.shadow.radius = 4;
    scene.add(l, l.target); return l;
  };
  const key = light(1.95, '#fffaf3', 9), sky = light(2.55, '#f4f7ff', 9);
  const focus = new T.Vector3();
  const font = new Font(new TTFLoader().parse(await (await fetch(fontUrl)).arrayBuffer()));

  const mats = {
    cobalt: new T.MeshPhysicalMaterial({ color: COL.cobalt, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.17 }),
    white: new T.MeshPhysicalMaterial({ color: '#fbfcff', roughness: 0.38, clearcoat: 0.7, clearcoatRoughness: 0.12 }),
    typeW: new T.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.35, emissive: '#ffffff', emissiveIntensity: 0.34 }),
    typeB: new T.MeshPhysicalMaterial({ color: COL.cobalt, roughness: 0.3, clearcoat: 0.8 }),
    orange: new T.MeshPhysicalMaterial({ color: COL.orange, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }),
    floor: new T.MeshStandardMaterial({ color: '#f8faff', roughness: 1, metalness: 0 }),
  };
  Object.entries({ cobalt: 0.5, white: 0.3, typeW: 0.25, typeB: 0.6, orange: 0.6 }).forEach(([k, v]) => Object.assign(mats[k], { envMap, envMapIntensity: v }));
  // a polished floor: the set drawn once more upside down, at a third of the size, softened by a different shift in every sample
  const mirror = new T.WebGLRenderTarget(W / 3, H / 3, { type: T.HalfFloatType }), gloss = { mir: { value: mirror.texture }, shift: { value: new T.Vector2() }, amount: { value: 0.26 }, reach: { value: new T.Vector2(0.6, 0.55) } };
  mats.floor.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, gloss);
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'uniform sampler2D mir;uniform vec2 shift;uniform float amount;uniform vec2 reach;void main() {')
      .replace('#include <opaque_fragment>', `vec4 rf=texture2D(mir,gl_FragCoord.xy/vec2(${W}.,${H}.)+shift);float wz=(inverse(viewMatrix)*vec4(-vViewPosition,1.)).z;float fr=(amount+.35*pow(1.-abs(dot(normal,normalize(vViewPosition))),4.))*exp(-max(wz-reach.x,0.)*reach.y);outgoingLight=mix(outgoingLight,rf.rgb,rf.a*fr);
#include <opaque_fragment>`);
  };
  const textCache = new Map();
  const textGeo = (s, size, depth = 0.05) => {
    const k = `${s}|${size}|${depth}`;
    if (!textCache.has(k)) {
      const g = new TextGeometry(s, { font, size, depth, curveSegments: 10, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.008, bevelSegments: 3 });
      g.computeBoundingBox(); textCache.set(k, g);
    }
    return textCache.get(k);
  };
  // raised type standing on z = 0, centred on its width; y on the lowercase middle so lines share a baseline
  const text = (s, size, mat, depth = 0.05) => {
    const g = textGeo(s, size, depth), m = new T.Mesh(g, mat), b = g.boundingBox;
    m.position.set(-(b.min.x + b.max.x) / 2, 0, 0); m.castShadow = true; m.receiveShadow = true;
    const o = new T.Group(); o.add(m); o.userData.w = b.max.x - b.min.x; o.userData.mesh = m; return o;
  };
  // a word as separate letters, so that some can light up
  const word = (s, size, mat, depth = 0.05) => {
    const o = new T.Group(), full = textGeo(s, size, depth).boundingBox, letters = [];
    for (let i = 0; i < s.length; i++) {
      const pre = i ? textGeo(s.slice(0, i + 1), size, depth).boundingBox.max.x : textGeo(s[0], size, depth).boundingBox.max.x;
      const g = textGeo(s[i], size, depth), m = new T.Mesh(g, mat.clone());
      m.castShadow = m.receiveShadow = true; m.position.x = pre - g.boundingBox.max.x - (full.min.x + full.max.x) / 2; m.userData.x0 = m.position.x;
      o.add(m); letters.push(m);
    }
    o.userData.w = full.max.x - full.min.x; o.userData.letters = letters; return o;
  };
  const block = (w, h, d, mat, rad = 0.16) => { const m = new T.Mesh(new RoundedBoxGeometry(w, h, d, 8, rad), mat); m.castShadow = m.receiveShadow = true; return m; };

  // clear glass: only its reflections and a tinted rim are drawn, so what is inside stays readable
  const rim = (color, power, strength) => new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: { value: new T.Color(color) }, p: { value: power }, s: { value: strength } },
    vertexShader: 'varying vec3 n,v;void main(){vec4 q=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;v=-q.xyz;gl_Position=projectionMatrix*q;}',
    fragmentShader: 'uniform vec3 c;uniform float p,s;varying vec3 n,v;void main(){float f=pow(1.-abs(dot(normalize(n),normalize(v))),p);gl_FragColor=vec4(c,clamp(f*s+.05,0.,.9));}' });
  const shine = () => new T.MeshPhysicalMaterial({ color: '#000000', roughness: 0.13, envMap, envMapIntensity: 1.1, transparent: true, depthWrite: false, blending: T.AdditiveBlending });
  const glass = (geo, color = '#3f68ff', power = 2.4, strength = 0.85) => {
    const o = new T.Group(), a = new T.Mesh(geo, rim(color, power, strength)), b = new T.Mesh(geo, shine());
    a.renderOrder = 5; b.renderOrder = 6; o.add(a, b); return o;
  };
  const glow = (color, k = 2.2) => new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(k) });

  // a rounded slab whose edges can be moved every frame: sides at x0..x1, y0..y1, each with its own rounding
  const slab = (d, mat, seg = 6) => {
    const g = new RoundedBoxGeometry(1, 1, d, seg, 0.2), m = new T.Mesh(g, mat), P = g.attributes.position, N = g.attributes.normal, S = P.array.slice();
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false; let key = '';
    m.userData.size = (x0, x1, y0, y1, [l, r0, t0, b] = [0.2, 0.2, 0.2, 0.2]) => {
      const now = [x0, x1, y0, y1, l, r0, t0, b].map((v) => v.toFixed(4)).join();
      if (now === key) return;
      key = now;
      const cap = Math.min(0.2, (x1 - x0) / 2, (y1 - y0) / 2);
      for (let i = 0; i < P.count; i++) {
        const right = S[i * 3] > 0, top = S[i * 3 + 1] > 0, rx = Math.min(cap, right ? r0 : l), ry = Math.min(cap, top ? t0 : b);
        P.setXY(i, (right ? x1 - rx : x0 + rx) + N.getX(i) * rx, (top ? y1 - ry : y0 + ry) + N.getY(i) * ry);
      }
      P.needsUpdate = true;
    };
    m.userData.size(-0.5, 0.5, -0.5, 0.5);
    return m;
  };
  // a ring whose radius and thickness change without one changing the other
  const hoop = (mat, seg = 128) => {
    const g = new T.TorusGeometry(1, 0.1, 20, seg), m = new T.Mesh(g, mat), P = g.attributes.position, N = g.attributes.normal, S = P.array.slice();
    m.frustumCulled = false; let key = '';
    m.userData.size = (R, tube) => {
      const now = R.toFixed(4) + tube.toFixed(4);
      if (now === key) return;
      key = now;
      for (let i = 0; i < P.count; i++) {
        const nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i), cx = S[i * 3] - nx * 0.1, cy = S[i * 3 + 1] - ny * 0.1;
        P.setXYZ(i, cx * R + nx * tube, cy * R + ny * tube, nz * tube);
      }
      P.needsUpdate = true;
    };
    return m;
  };

  // averaging: each frame is N renders with the lights, the pixel grid and the moment moved a little
  const opt = { type: T.HalfFloatType, minFilter: T.NearestFilter, magFilter: T.NearestFilter };
  const one = new T.WebGLRenderTarget(W, H, opt), sum = new T.WebGLRenderTarget(W, H, { ...opt, type: T.FloatType, depthBuffer: false });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), qs = new T.Scene(), qc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  quad.frustumCulled = false; qs.add(quad);
  const V = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}';
  const add = new T.ShaderMaterial({ uniforms: { a: { value: one.texture }, k: { value: 1 } }, vertexShader: V, depthTest: false, depthWrite: false,
    fragmentShader: 'uniform sampler2D a;uniform float k;varying vec2 u;void main(){gl_FragColor=vec4(min(texture2D(a,u).rgb,vec3(6.))*k,1.);}',
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendEquation: T.AddEquation });
  const show = new T.ShaderMaterial({ uniforms: { a: { value: sum.texture }, seed: { value: 0 }, ex: { value: 1.2 } }, vertexShader: V, depthTest: false,
    fragmentShader: `uniform sampler2D a;uniform float seed,ex;varying vec2 u;
      float n(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233))+seed)*43758.5453);}
      vec3 tone(vec3 x){float p=max(x.r,max(x.g,x.b));float s=.78;if(p<s)return x;float q=1.-(1.-s)*(1.-s)/(p+1.-2.*s);x*=q/p;return mix(x,vec3(q),1.-1./(.15*(p-q)+1.));}
      void main(){vec3 c=texture2D(a,u).rgb*ex;
      vec3 g=vec3(0.);float w=0.;for(int i=0;i<24;i++){float f=float(i)*2.39996,d=sqrt(float(i)+.5)*.0075;vec3 s=texture2D(a,u+vec2(cos(f)*1.777,sin(f))*d).rgb;g+=max(s-1.05,0.);w+=1.;}
      c+=g/w*.35;c=tone(c);c=mix(c*12.92,1.055*pow(max(c,0.0031),vec3(1./2.4))-.055,step(.0031308,c));
      vec2 v=u-.5;c=mix(c,c*vec3(.80,.88,1.),.42*smoothstep(.2,1.,dot(v,v)*1.8));c+=(n(gl_FragCoord.xy)-.5)/255.*1.6;gl_FragColor=vec4(c,1.);}` });
  const view = { cam, focus, fog: scene.fog, sx: 0, sy: 0, lens: 0.05 }; // sx, sy: how far the picture's centre is moved off what the camera looks at
  const halton = (i, b) => { let f = 1, x = 0; while (i > 0) { f /= b; x += f * (i % b); i = Math.floor(i / b); } return x; };
  const eye = new T.Vector3(), side = new T.Vector3(), up = new T.Vector3();
  function render(t, pose, { n = 24, shutter = 0.5 / 30, seed = 0 } = {}) {
    r.setRenderTarget(sum); r.setClearColor(0, 1); r.clear(); r.autoClear = false;
    for (let i = 0; i < n; i++) {
      const a = halton(i + 1, 2), b = halton(i + 1, 3), c = halton(i + 1, 5), d = halton(i + 1, 7);
      pose(t + (((i * 7) % n) / n - 0.5) * shutter, view);
      // a real lens: the eye moves a little around its place while the point looked at stays sharp
      const la = 2.39996 * i, lr = view.lens * Math.sqrt((i + 0.5) / n);
      cam.updateMatrixWorld(); side.setFromMatrixColumn(cam.matrixWorld, 0); up.setFromMatrixColumn(cam.matrixWorld, 1);
      const far = eye.copy(focus).sub(cam.position).length(), dx = Math.cos(la) * lr, dy = Math.sin(la) * lr;
      cam.position.addScaledVector(side, dx).addScaledVector(up, dy);
      const shiftX = (-dx / far) / (2 * Math.tan((cam.fov * Math.PI) / 360) * cam.aspect), shiftY = (-dy / far) / (2 * Math.tan((cam.fov * Math.PI) / 360));
      cam.setViewOffset(W, H, (view.sx + shiftX) * W + a - 0.5, (view.sy - shiftY) * H + b - 0.5, W, H); cam.updateProjectionMatrix();
      const R = 2.6 * Math.sqrt(a), th = b * 6.2832;
      key.target.position.copy(focus); key.position.set(-5 + R * Math.cos(th), 10 + R * 0.3 * Math.sin(th), 7 + R * Math.sin(th)).add(focus);
      const y = 0.25 + 0.75 * c, q = Math.sqrt(1 - y * y), ph = d * 6.2832;
      sky.target.position.copy(focus); sky.position.set(q * Math.cos(ph), y, q * Math.sin(ph)).multiplyScalar(14).add(focus);
      const bg = scene.background, m = mats.floor;
      m.visible = false; scene.background = null; scene.scale.y = -1; r.shadowMap.autoUpdate = false; key.shadow.intensity = sky.shadow.intensity = 0;
      r.setClearColor(0, 0); r.setRenderTarget(mirror); r.clear(); r.render(scene, cam);
      m.visible = true; scene.background = bg; scene.scale.y = 1; r.shadowMap.autoUpdate = true; key.shadow.intensity = sky.shadow.intensity = 1;
      const ga = 2.39996 * (i + 0.7), gr = 0.012 * Math.sqrt((((i * 5) % n) + 0.5) / n);
      gloss.shift.value.set(Math.cos(ga) * gr * 1.4, Math.sin(ga) * gr);
      r.setClearColor(0, 1); r.setRenderTarget(one); r.clear(); r.render(scene, cam);
      add.uniforms.k.value = 1 / n; quad.material = add; r.setRenderTarget(sum); r.render(qs, qc);
    }
    show.uniforms.seed.value = seed; quad.material = show; r.setRenderTarget(null); r.render(qs, qc);
  }
  await Promise.all(waiting);
  return { r, scene, cam, focus, mats, text, word, block, render, show, glass, glow, rim, shine, slab, hoop, envMap, T };
}
