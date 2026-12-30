/* What every part of the 3D office shares: three.js (T), canvas, renderer, scene, camera, lights, map controls, the office
   record (G) and the stage's public object (api). Nothing here may depend on another stage module. */
import { $, toast } from '../lib/dom.js';
import { makeStub } from './stub.js';
import { S } from '../state.js';

const T = window.THREE;
const canvas = $('#gl'),
  pinsEl = $('#pins');
const store = (() => {
  try {
    return window.localStorage;
  } catch (_) {
    return null;
  }
})(); // null where storage is blocked
const api = Object.assign(makeStub(), { ok: true }); // the stage's public face (filled in by api.js)
pinsEl.style.visibility = 'hidden';

/* The renderer: WebGPU first; WebGL 2 when the browser has no WebGPU, or when WebGPU lost its device here in the last 24
   hours. Throws when neither works (the app then runs without the office). */
const GPU_KEY = 'dmc-render-webgl-until';
let renderer = null,
  gpuReady = false;
function createRenderer() {
  const forceWebGL = !!store && +(store.getItem(GPU_KEY) || 0) > Date.now();
  renderer = new T.WebGPURenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance', forceWebGL });
  renderer.onDeviceLost = info => {
    console.warn('DMC Render: GPU device lost', info && info.message);
    if (renderer.backend && renderer.backend.isWebGPUBackend && store)
      try {
        store.setItem(GPU_KEY, String(Date.now() + 864e5));
        store.removeItem('dmc-gfx-step'); // and not at the graphics it was lost on (graphics.js)
      } catch (_) {}
    gpuReady = false;
    const again = () => {
      if (S.run) return setTimeout(again, 3000);
      location.reload();
    }; // reopen on WebGL 2 once nothing is running
    toast('Card đồ hoạ vừa ngắt WebGPU. Văn phòng sẽ mở lại bằng WebGL 2 khi team rảnh tay.', 6000);
    again();
  };
  api.ready = renderer.init().then(
    () => {
      gpuReady = true;
      api.backend = renderer.backend && renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
    },
    e => {
      api.ok = false;
      api.reason = 'Máy này chưa hiển thị được 3D (WebGPU / WebGL 2). Team vẫn làm việc bình thường.';
      console.warn(e);
    },
  );
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap; // PCFSoft is gone from three's WebGPU renderer (it fell back to PCF with a warning)
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.dithering = true; // half a step of 8-bit colour, unseen by itself: wide soft gradients (floor, glass) show no bands
  renderer.setClearColor(0x000000, 0);
  return renderer;
}

const scene = new T.Scene();
/* The camera sees REACH metres to either side of the point it looks at (keepDepth, each frame), more than any office is deep.
   It used to see 800 m: the depth buffer then told surfaces apart only from about a tenth of a millimetre, and thin things
   showed the layer behind them (blotches along the iMacs' chins, whose glass is a 0.4 mm shell). */
const REACH = 60;
/* The picture's pixels against the scene's, along one side: 1, or less where the frames add up to a finer picture than each
   one draws (TAAU, see pipeline.js). What fades or softens by the size of a pixel (textures, lines worked out in a shader)
   goes by the picture's, else it would stay as soft as the frames are small. */
const finer = T.TSL.uniform(1).setGroup(T.TSL.renderGroup);
const camera = new T.OrthographicCamera(-10, 10, 10, -10, 0, 2 * REACH);
// a warm sun and a faintly cool sky, the same pair the floor and wall light was baked with (bake_stream_light.py --sun/--sky),
// so the furniture sits in the same light as the room around it
const hemi = new T.HemisphereLight(0xf0f4ff, 0xd4dae6, 1.45);
const sun = new T.DirectionalLight(0xfff0dc, 2.35);
const sunFall = new T.Vector3(0.48, -0.79, -0.38); // the way its light travels, about 52 degrees down
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
const fill = new T.DirectionalLight(0xe4ebff, 0.55);
const world = new T.Group(),
  people = new T.Group(),
  fxg = new T.Group();

scene.add(hemi, sun, sun.target, fill, fill.target, world, people, fxg);

const controls = new T.MapControls(camera, canvas);
Object.assign(controls, {
  enableDamping: true,
  dampingFactor: 0.09,
  zoomToCursor: true,
  minPolarAngle: 0.32,
  maxPolarAngle: 1.22,
  minZoom: 0.55,
  maxZoom: 14, // close enough to read a computer's screen
  rotateSpeed: 0.55,
  zoomSpeed: 1.1,
});
// right drag moves the office, a left drag (and the middle button, pressed, not rolled) turns it; the wheel zooms (input.js).
// Shift, Ctrl or Cmd with a left drag moves the office too (MapControls swaps the two while one is held)
controls.mouseButtons = { LEFT: T.MOUSE.ROTATE, MIDDLE: T.MOUSE.ROTATE, RIGHT: T.MOUSE.PAN };

const G = {
  view: { w: 0, h: 0 }, // the canvas in CSS pixels, set when it changes (loop.js): reading it off the page costs a layout
  office: null,
  rugs: [],
  cobalt: false,
  standing: false, // this layout has no seats, including at the meeting table
  floorY: 0,
  bounds: new T.Box3(),
  center: new T.Vector3(),
  radius: 14,
  ext: { x: 30, y: 18 },
  unit: 0.03,
  anchors: {},
  fallback: {},
  zoneCenter: {},
  pois: [],
  screens: {},
  keys: {}, // each person's keyboard: where a typing Minion puts its hands (office.js fitScreens)
  screenTex: {},
  hits: [],
  boards: [],
  tvTex: null,
  tvShow: null,
  signTex: null,
  trayPos: null,
  nav: null,
  name: '',
  custom: false,
  found: [],
  missing: [],
  tris: 0,
  meshes: 0,
  follow: null,
  ambient: true,
  still: false, // (tests) people, and the chairs they move, stop where they are
  fc: null,
  sheets: [],
};
const v3 = new T.Vector3(),
  v3b = new T.Vector3();
const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;

export {
  G,
  REACH,
  T,
  api,
  camera,
  canvas,
  controls,
  createRenderer,
  fill,
  finer,
  fxg,
  gpuReady,
  hemi,
  people,
  pinsEl,
  renderer,
  scene,
  seeded,
  store,
  sun,
  sunFall,
  v3,
  v3b,
  world,
};
