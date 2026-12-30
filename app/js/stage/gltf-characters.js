/* The glTF characters with clips (Idle, Walk, Sit, Typing, Talk, Wave, …) worn on each person's rig.
   A model may say, in its scene's extras, how tall to show it (height, metres), how fast its walk clip walks (walkSpeed,
   m/s), how far sitting raises its head (sitLift, metres), the seat height its sitting clips are made for (seat, metres) and
   how its face moves (face: see face.js) and how far its back bends for a feeling (bend: a share):
   blender/export_crewmate.py writes them. How wide a person is, for keeping people apart, is measured off the model. */
import { chairHands } from './chairs.js';
import { chars, tread } from './characters.js';
import { G, T } from './core.js';
import { studioCrew } from './crew-look.js';
import { rigFace, unturnHead, updateFace } from './face.js';
import { feelPose } from './feelings.js';
import { disposeTree } from './geometry.js';
import { wake } from './loop.js';
import { parseGlb } from './office.js';
import { MECH } from './mechanics.js';
import { reachKeys, releaseKeys } from './reach.js';
import { fitEase, fitHop, fitPose, fitSeat, unFit } from './seatfit.js';
import { takeSeat } from './seating.js';
import { clamp } from '../lib/util.js';
import { S } from '../state.js';
import { skillOf } from '../team/growth.js';
import { WALKS } from '../team/life.js';
import { STAFF, WHO } from '../team/team.js';

// what each clip is for, by its name; the first match wins, so "SitTalk" is not taken for sitting or for talking
const CLIPS = [
  ['sitdeeptalk', /sit.?deep.?talk/i],
  ['sitdeepcheer', /sit.?deep.?cheer/i],
  ['sitdeep', /sit.?deep/i],
  ['sittalk', /sit.?talk|seated.?talk/i],
  ['sitcheer', /sit.?cheer|seated.?cheer/i],
  ['type', /typ|keyboard|desk|work/i],
  ['sit', /sit/i],
  ['run', /^run$/i],
  ['walk', /walk|run|jog/i],
  ['cheer', /cheer|danc|celebr|happy|victory/i],
  ['wave', /wave|greet|hello/i],
  ['talk', /talk|speak|conversation/i],
  ['idle', /idle|stand|breath/i],
];
// a clip the model lacks: its nearest kin, then idle. A seated person never falls back to a standing clip: it would stand
// them up inside the chair
const KIN = {
  cheer: 'wave',
  sittalk: 'sit',
  sitcheer: 'sit',
  type: 'sit',
  sitdeep: 'sit',
  sitdeeptalk: 'sitdeep',
  sitdeepcheer: 'sitdeep',
};
const BLEND = 0.4; // seconds one clip takes to give way to the next: long enough not to snap, short enough to keep up
const PERSON = { height: 1.62, walkSpeed: 1.4, sitLift: 0 }; // a model that says nothing is taken for a person
const num = (v, lo, hi, d) => (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : d);

// the clip a person's state calls for; someone seated only ever gets a seated clip
function clipFor(c) {
  const w = c.w;
  // The studio stride starts on contact. Trigger it as soon as the path
  // advances, instead of waiting for the procedural walk weight to rise.
  if (c.glb.groundedStride ? c.tw.walk && c.go > 0 : w.walk > 0.5)
    return c.hurry && c.actions.run && c.actions.walk ? 'run' : 'walk';
  if (c.tw.sit > 0.5) {
    const seat = c.seatDeep ? 'sitdeep' : 'sit'; // a sofa or an armchair: legs out along the cushion
    if (w.cheer > 0.5) return seat + 'cheer';
    if (w.type > 0.5 && !c.seatDeep) return 'type';
    return w.talk > 0.5 ? seat + 'talk' : seat;
  }
  if (w.cheer > 0.5) return 'cheer';
  if (w.wave > 0.5) return 'wave';
  if (w.talk > 0.5) return 'talk';
  return G.standing && w.type > 0.5 && c.actions.standType ? 'standType' : 'idle';
}
/* How each walks, laid over the shared walk clip (WALKS, team/life.js). Read from the feet as the clip moves them: the
   one lower is the one stood on (stance, −1 left … +1 right). The whole body rocks over that foot, turned about the
   sole so it stays planted (the waddle); above the hips the body leans and turns with the step, so the feet are left as
   the clip plants them. No bone is moved apart from its parent (a bob lifted the spine off the hips and stretched the
   waist into a fold): the clip's own bounce is the bounce. A mood shows in it too: tired drags and droops,
   happy swings, angry leans in and stomps; a walk style's bounce and double no longer apply here. */
const MOODS = {
  tired: { bounce: 0.3, double: 0, sway: 1.4, lean: 0.08, twist: 0.5 },
  sleepy: { bounce: 0.3, double: 0, sway: 1.5, lean: 0.1, twist: 0.5 },
  happy: { bounce: 1.5, double: 0.5, sway: 1.1, lean: 0, twist: 1.2 },
  angry: { bounce: 0.7, double: 0, sway: 0.7, lean: 0.07, twist: 1.6 },
  stressed: { bounce: 0.8, double: 0, sway: 0.9, lean: 0.04, twist: 0.8 },
};
const GAIT_KEYS = ['bounce', 'double', 'sway', 'lean', 'twist'],
  foot = [new T.Vector3(), new T.Vector3()],
  pivot = new T.Vector3(),
  turned = new T.Vector3(),
  hipsQ = new T.Quaternion(),
  rootQ = new T.Quaternion(),
  bend = new T.Quaternion(),
  ge = new T.Euler();
function gait(c, dt) {
  const walk = c.w.walk;
  if (c.feet === undefined) {
    c.feet = [null, null];
    c.model.traverse(o => {
      if (!o.isBone) return;
      if (/LeftFoot$/.test(o.name)) c.feet[0] = o;
      if (/RightFoot$/.test(o.name)) c.feet[1] = o;
      if (/Spine$/.test(o.name)) c.spine = o;
    });
    c.stance = 0;
    c.soles = [Infinity, Infinity]; // how low each foot comes in the walk (the rig may not hold its ankles level)
    c.gait = { ...(WALKS[c.id] || WALKS.You) };
  }
  // the style eases to who they are and how they feel (a couple of seconds)
  const own = WALKS[c.id] || WALKS.You,
    mood = MOODS[c.feelMood],
    g = c.gait,
    k = 1 - Math.exp(-dt * 1.5);
  for (const key of GAIT_KEYS) {
    let to = own[key];
    if (mood) to = key === 'lean' ? to + mood.lean : key === 'double' ? Math.max(to, mood.double) : to * mood[key];
    g[key] += (to - g[key]) * k;
  }
  if (walk < 0.01 || !c.feet[0] || !c.feet[1]) return;
  for (let i = 0; i < 2; i++) {
    c.feet[i].updateWorldMatrix(true, false);
    c.root.worldToLocal(c.feet[i].getWorldPosition(foot[i]));
    if (walk > 0.5) c.soles[i] = Math.min(c.soles[i], foot[i].y);
  }
  // the clip lifts the free foot some 4 % of the height: once it is half way up, it is all one foot's weight
  const lift = 0.02 * c.glb.height,
    up = i => (c.soles[i] < Infinity ? foot[i].y - c.soles[i] : 0),
    raw = clamp((up(0) - up(1)) / lift, -1, 1);
  c.stance += (raw - c.stance) * (1 - Math.exp(-dt * 16));
  // The studio clips already transfer weight at the hips. Only add a little
  // personal sway here so the boot doesn't tip off its supporting edge.
  const style = c.glb.groundedStride ? 0.26 : G.standing && c.current === c.actions.run ? 0.34 : 1;
  const st = c.stance,
    side = Math.sign(foot[1].x - foot[0].x) || -1,
    roll = -g.sway * st * side * walk * MECH.swing * style;
  // rocked over the standing foot: turned about its sole, which stays where it is (none of it left as st crosses 0)
  c.model.rotation.set(0, 0, roll);
  pivot.copy(foot[st > 0 ? 1 : 0]).setY(0);
  turned.copy(pivot).sub(c.model.position).applyQuaternion(c.model.quaternion);
  c.model.position.copy(pivot).sub(turned);
  if (!c.spine) return;
  // above the hips: leaning, turned with the step (about the person's own axes) and bobbing
  const hips = c.spine.parent;
  hips.updateWorldMatrix(true, false);
  hips.getWorldQuaternion(hipsQ);
  c.root.getWorldQuaternion(rootQ);
  ge.set(g.lean * walk * style, g.twist * st * walk * MECH.swing * style, 0);
  bend.setFromEuler(ge);
  hipsQ.invert().multiply(rootQ); // the person's frame, seen from the hips
  // kept as the clip left it, to go back before the next frame (unGait): the mixer writes a bone only when the clip's
  // value changes, so a turn left on would pile up step after step
  const h = c.gaitHeld || (c.gaitHeld = { q: new T.Quaternion(), on: false });
  h.q.copy(c.spine.quaternion);
  h.on = true;
  c.spine.quaternion.premultiply(bend.premultiply(hipsQ).multiply(hipsQ.invert()));
}
function unGait(c) {
  const h = c.gaitHeld;
  if (!h || !h.on) return;
  c.spine.quaternion.copy(h.q);
  h.on = false;
}
function glbPose(c, dt, now) {
  const w = c.w,
    A = c.actions,
    want = clipFor(c);
  let k = want;
  while (k && !A[k]) k = KIN[k]; // the nearest kin the model has
  const act = A[k] || (c.tw.sit > 0.5 && A.sit) || A.idle || Object.values(A)[0];
  if (act !== c.current) {
    act.reset();
    // Choose a leading foot at touchdown, never a random point in the air.
    const entering = c.glb.groundedStride && (act === A.walk || act === A.run),
      leaving = c.glb.groundedStride && c.current && (c.current === A.walk || c.current === A.run),
      fade = entering ? 0.12 : leaving ? 0.15 : BLEND;
    act.time = (entering ? (Math.round(c.seed) % 2) * 0.5 : (c.seed * 0.618) % 1) * act.getClip().duration;
    act.fadeIn(fade).play();
    if (c.current) c.current.fadeOut(fade);
    c.current = act;
  }
  // Include acceleration and braking. A minimum playback rate would move
  // the supporting foot backwards when the crew waits or starts to move.
  const minRate = c.glb.groundedStride ? 0 : 0.5;
  if (A.walk) A.walk.timeScale = clamp((c.speed * c.go) / c.glb.walkSpeed, minRate, 4);
  if (A.run) A.run.timeScale = clamp((c.speed * c.go) / c.glb.runSpeed, minRate, 4);
  if (A.type) A.type.timeScale = 1 + 0.35 * skillOf(S.growth[c.id]); // practised hands type quicker (team/growth.js)
  if (A.standType) A.standType.timeScale = A.type.timeScale;
  // down onto a low seat or up onto a high one: the sitting clip is made for one seat height (seat), this seat's is seatTop;
  // and from there as the body itself was measured to need on this seat (seatfit.js): onto the cushion, clear of the backrest
  const lower = c.seatTop != null && c.glb.seat ? clamp(c.seatTop - c.glb.seat, -0.3, 0.2) : 0,
    fit = fitEase(c, dt);
  // forward on the seat, clear of the backrest, and further while typing if the arms are short (reach.js)
  c.model.position.set(
    fit.side * w.sit,
    c.glb.y0 + (lower + fit.up) * w.sit,
    ((c.seatOff || 0) + fit.fwd + (c.scoot || 0) * w.type) * w.sit,
  );
  c.body.position.y = (c.glb.sitLift + lower + fit.up) * w.sit; // the name tag rises (or sinks) with the head
  c.model.rotation.set(0, 0, 0);
  // back to the clip's pose, last turn first: the face's, then typing's and the feelings', then the seat's and the walk's
  unturnHead(c);
  releaseKeys(c);
  unFit(c);
  unGait(c);
  c.mixer.update(dt);
  gait(c, dt); // each walks in their own way, over the one walk clip (team/life.js)
  fitPose(c); // squeezed in between a chair's armrests, boots lifted onto its cushion
  fitHop(c, now); // getting on or off a seat: lifted over its edge
  reachKeys(c, now); // typing: lean in, hands on the keys
  chairHands(c, now); // a hand on the chair while it is pulled out or pushed in (chairs.js)
  feelPose(c, now); // a slump, a stretch, a nod, fists on the desk (feelings.js)
  fitSeat(c, now); // how the pose as drawn meets the seat, for the next frames
  tread(c); // the shadow under each boot (characters.js)
  updateFace(c, dt, now);
}
/* A crewmate is a moulded vinyl figure with a glass visor. As exported its body is plain leather grain (rough everywhere), so
   under the office's soft light it read as matte clay, and the visor, dielectric at roughness 0.1, gave back only a faint
   sheen. The body keeps its colour, grain and roughness map and gets a thin clear coat over them, which catches the room's
   light panels and the sun as a soft highlight on the top of the head; the visor gets a hard clear coat and takes more of
   the room's reflection.
   Only these two materials, by name: other models keep their materials as made. */
const COATS = {
  body: [/body.?col/i, { clearcoat: 0.55, clearcoatRoughness: 0.32 }],
  visor: [/^visor$/i, { clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.6 }],
};
// what the coated material takes over from the model's own
const KEEP = 'name color map normalMap normalScale normalMapType roughness roughnessMap metalness metalnessMap aoMap'.split(' ');
KEEP.push('aoMapIntensity', 'emissive', 'emissiveMap', 'emissiveIntensity', 'side', 'transparent', 'opacity');
function coated(m) {
  if (!m || !m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) return m;
  const coat = Object.values(COATS).find(([re]) => re.test(m.name || ''));
  if (!coat) return m;
  const p = new T.MeshPhysicalNodeMaterial({ ...coat[1] });
  for (const k of KEEP) p[k] = m[k] && m[k].clone && !m[k].isTexture ? m[k].clone() : m[k]; // colours copied, textures shared
  if (coat[1].envMapIntensity == null) p.envMapIntensity = m.envMapIntensity;
  return p;
}
function useCharacterModel(id, gltf) {
  const c = chars[id],
    meta = gltf.scene.userData || {};
  const g = {
    height: num(meta.height, 0.3, 3, PERSON.height),
    groundedStride: meta.groundedStride === true,
    runSpeed: num(meta.runSpeed, 0.05, 5, PERSON.walkSpeed),
    walkSpeed: num(meta.walkSpeed, 0.05, 5, PERSON.walkSpeed),
    sitLift: num(meta.sitLift, -1, 1, PERSON.sitLift),
    seat: num(meta.seat, 0.2, 1, 0), // the seat height its sitting clip is made for (0: unknown, sit as made)
    bend: num(meta.bend, 0, 1, 1), // how much of a feeling's bend of the back it takes (a crewmate's bean: half)
  };
  const model = T.SkeletonUtils.clone(gltf.scene);
  const bb = new T.Box3().setFromObject(model),
    hgt = Math.max(0.01, bb.max.y - bb.min.y),
    s = g.height / hgt;
  model.scale.setScalar(s);
  model.position.y = g.y0 = -bb.min.y * s;
  const face = rigFace(model, meta.face);
  model.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = !(o.material && o.material.transparent); // a clear lens casts no shadow
    o.receiveShadow = true;
    o.frustumCulled = false;
    if (Array.isArray(o.material)) return;
    const finish = (G.cobalt || G.standing) && studioCrew(o, id);
    if (finish) {
      o.material = finish;
      return;
    }
    if (o.material && /shirt|top|body.?col|cloth|uniform/i.test(o.material.name || '')) {
      const mm = o.material.clone();
      mm.color = new T.Color(WHO[id].hue);
      o.material = mm;
      if (o.isSkinnedMesh && /uniform/i.test(mm.name || '')) strapsOnBody(o); // the Minions' overalls only
    }
    o.material = coated(o.material);
  });
  if (c.model) {
    c.root.remove(c.model);
    disposeTree(c.model);
  }
  if (c.top0 === undefined) c.top0 = c.top;
  c.model = model;
  c.reach = undefined; // the new model's arm bones are found when it first types (reach.js)
  c.fitRig = undefined; // and its skin against the seat when it first sits (seatfit.js)
  c.fits = undefined;
  c.fit = null;
  c.feet = undefined; // and its feet when it first walks
  c.gaitHeld = undefined;
  c.root.add(model);
  c.proc.visible = false;
  c.glb = g;
  c.top = g.height + (G.cobalt ? 0.135 : 0.2);
  c.face = face;
  if (c.bodyR0 === undefined) c.bodyR0 = c.bodyR;
  c.bodyR = trunkRadius(gltf, s) || c.bodyR0;
  if (c.seat) takeSeat(c, c.seat); // seated already: a wider body sits further forward
  c.mixer = new T.AnimationMixer(model);
  c.actions = {};
  c.current = null;
  for (const clip of gltf.animations || []) {
    startAtZero(clip);
    const hit = CLIPS.find(([key, re]) => re.test(clip.name) && !c.actions[key]);
    if (hit) c.actions[hit[0]] = c.mixer.clipAction(clip);
  }
  if (c.actions.run && !c.actions.walk) c.actions.walk = c.actions.run;
  // The supplied Typing clip lifts the pelvis onto a chair and swings both legs forward.
  // Keep only the gestures above the hips. Feet stay in their standing rest pose, even while the clip fades in.
  if (c.actions.type && c.actions.idle) {
    const type = c.actions.type.getClip(),
      gestures = type.tracks.filter(tr => /(?:Spine\d*|Neck|Head(?:Top)?|Arm|Hand\w*)\./i.test(tr.name));
    if (gestures.length) c.actions.standType = c.mixer.clipAction(new T.AnimationClip('StandTyping', type.duration, gestures));
  }
  if (!Object.keys(c.actions).length && gltf.animations && gltf.animations[0])
    c.actions.idle = c.mixer.clipAction(gltf.animations[0]);
  if (!Object.keys(c.actions).length) {
    c.mixer = null;
    c.actions = null;
  }
}

/* The overalls follow the skin under them, as the model paints them, except that a few strap vertices are painted onto
   the forearm and hand: an arm reaching for the keys tore those out of the strap into a spike. Their share goes to the
   upper arm on that side, as the skin there has it. Once per geometry (clones share it). */
function strapsOnBody(o) {
  const g = o.geometry,
    si = g.attributes.skinIndex,
    sw = g.attributes.skinWeight;
  if (!si || !sw || g.userData.strapsOnBody) return;
  g.userData.strapsOnBody = true;
  const bones = o.skeleton.bones,
    to = bones.map(b => {
      const m = /(Left|Right)(ForeArm|Hand)/.exec(b.name || '');
      return m ? bones.findIndex(x => new RegExp(m[1] + 'Arm$').test(x.name || '')) : -1;
    });
  for (let i = 0; i < si.count; i++)
    for (let k = 0; k < 4; k++) {
      const j = to[si.getComponent(i, k)];
      if (j >= 0 && sw.getComponent(i, k) > 0) si.setComponent(i, k, j);
    }
  si.needsUpdate = true;
}

/* A clip whose first key is not at 0 holds that pose until it is: once a loop, a visible hitch (Blender's exporter starts at
   frame 1, 1/24 s in, unless told to slide the keys to zero). Shared clips are shifted once. */
function startAtZero(clip) {
  let t0 = Infinity;
  for (const tr of clip.tracks) if (tr.times.length) t0 = Math.min(t0, tr.times[0]);
  if (!(t0 > 1e-4) || !isFinite(t0)) return;
  for (const tr of clip.tracks) tr.shift(-t0);
  clip.resetDuration();
}

/* How wide the body is: half its width across the shoulders, from every vertex a bone of the body carries (arms, hands
   and legs left out, they swing), in metres at the shown scale. Side to side, not front to back: goggles stick out in
   front, but a body is as round as its sides. The 97th percentile, so a stray vertex does not widen everyone. (Every
   vertex, and every bone but the limbs: a crewmate's bean is mostly its HeadTop's, and its backpack's lower half the
   hips', so the hips, spine and head alone held a few dozen vertices near its middle and read it 2.5 cm too narrow.)
   Worked out once per file: everybody who wears it has the same body. */
const trunks = new WeakMap();
function trunkRadius(gltf, s) {
  if (!trunks.has(gltf)) trunks.set(gltf, trunkWidth(gltf.scene));
  const half = trunks.get(gltf);
  return half && clamp(half * s, 0.16, 0.4);
}
function trunkWidth(model) {
  const r = [];
  model.traverse(o => {
    if (!o.isSkinnedMesh || !o.skeleton) return;
    const pos = o.geometry.attributes.position,
      si = o.geometry.attributes.skinIndex,
      sw = o.geometry.attributes.skinWeight;
    if (!pos || !si || !sw) return;
    const trunk = o.skeleton.bones.map(b => !/leg|foot|toe|arm|hand|shoulder|thumb|index|middle|ring|pinky|root/i.test(b.name));
    for (let i = 0; i < pos.count; i++) {
      let best = 0,
        bi = -1;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w > best) {
          best = w;
          bi = si.getComponent(i, k);
        }
      }
      if (bi >= 0 && trunk[bi]) r.push(Math.abs(pos.getX(i)));
    }
  });
  if (r.length < 20) return 0;
  r.sort((a, b) => a - b);
  return r[Math.floor(r.length * 0.97)];
}

async function loadCharacter(buf, name, who) {
  let gltf;
  try {
    gltf = await parseGlb(buf);
  } catch (e) {
    throw new Error('Không đọc được file nhân vật: ' + String((e && e.message) || e).slice(0, 140));
  }
  if (!gltf.scene) throw new Error('File nhân vật không có cảnh 3D nào.');
  const ids = (who === '*' ? ['Michael', ...STAFF, 'You'] : Array.isArray(who) ? who : [who]).filter(id => chars[id]);
  for (const id of ids) useCharacterModel(id, gltf);
  wake(2000);
  return { ids, clips: (gltf.animations || []).map(a => a.name) };
}
function resetCharacters() {
  for (const id in chars) {
    const c = chars[id];
    if (c.model) {
      c.root.remove(c.model);
      disposeTree(c.model);
      c.model = null;
    }
    if (c.top0 !== undefined) c.top = c.top0;
    c.mixer = null;
    c.actions = null;
    c.current = null;
    c.glb = null;
    c.face = null;
    c.fitRig = undefined;
    c.fits = undefined;
    c.fit = null;
    if (c.bodyR0 !== undefined) c.bodyR = c.bodyR0;
    c.proc.visible = true;
  }
  wake();
}

export { glbPose, loadCharacter, resetCharacters };
