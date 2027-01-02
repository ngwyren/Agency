/* DMC Render, the frame graph on the GPU: one scene pass, GTAO, SSR, TRAA (MSAA on Low), glow, colour grade. */
import { clamp } from '../lib/util.js';
import { G, REACH, T, camera, finer, renderer, scene } from './core.js';
import { gfx, gfxStart } from './graphics.js';
import { setShadowMapSize } from './lighting.js';

/* DMC Render: the app's own frame graph on WebGPU (WebGL 2 when WebGPU is missing):
   main:     the scene, drawn once: the lit image, plus normals, motion, metalness/roughness and depth for the effects
             (on Low, the lit image alone)
   GTAO:     ground-truth ambient occlusion at half resolution, laid over the lit image as contact shadow
   SSR:      screen-space reflections on glossy surfaces (floor, glass, metal)
   TRAA:     temporal anti-aliasing, which also cleans up the AO/SSR noise. Where the scene is drawn smaller than the screen
             (gfx.scale), TAAU does the same job and builds the picture at the screen's own resolution
   Neutral tone curve and sRGB at the very end. Light that never moves is baked in Blender (BAKED_*), so the GPU only pays for
   what moves; the baked light already carries the bounce light a screen-space GI pass would add.
   The cobalt studio goes without SSR: nothing there is a mirror but the slim frames of the glass, where the traced picture
   came out as blotches; they get a steady light off the floor instead (studio.js), and the frame seven passes less.
   Levels: 2 High (AO and reflections at half resolution, TRAA, a soft glow, 4K shadows) > 1 Medium (the same, 2K shadows,
   no glow) > 0 Low (MSAA only). */
function makeEngine() {
  const F = T.TSL,
    FX = T.FX;
  const rp = new (T.RenderPipeline || T.PostProcessing)(renderer);
  /* One pass draws the lit picture and, beside it, everything the effects read: normals, motion, metalness/roughness and
     depth. (A pass of its own used to draw normals, motion and depth first, so every object was handed to the GPU twice a
     frame; that hand-over, not the pixels, is most of a frame's cost on the processor.)
     Glass stays out of normals and motion, as it stays out of depth (see-through materials do not write depth), so AO and
     reflections read the table behind a pane, not the pane: a see-through material writes zero alpha to those two targets,
     and they blend the way the material does, which then keeps what was drawn behind it. */
  const solidOnly = v => F.Fn(b => (b.material && b.material.transparent ? F.vec4(0) : v))();
  // Beside the motion goes how much of this frame the pixel must take (fresh.js): the picture on a screen has changed there
  const fresh = F.Fn(b => (b.material && b.material.freshNode) || F.float(0))();
  const main = F.pass(scene, camera);
  const pictures = {
    output: F.output,
    normal: solidOnly(F.vec4(F.packNormalToRGB(F.normalView), 1)),
    velocity: solidOnly(F.vec4(F.velocity, fresh, 1)),
  };
  // Metalness and roughness are for the reflections alone. The studio has none, so there its pass goes without that picture:
  // one less for every object, and for every layer of glass over it, to write (writes, below)
  const withTargets = more => {
    const t = F.mrt({ ...pictures, ...more });
    t.setBlendMode('normal', t.getBlendMode('output'));
    t.setBlendMode('velocity', t.getBlendMode('output'));
    return t;
  };
  const matte = withTargets({}),
    mirrored = withTargets({ metalrough: F.vec2(F.metalness, F.roughness) });
  main.setMRT(mirrored);
  main.getTexture('normal').type = T.UnsignedByteType;
  const metalRough = main.getTexture('metalrough');
  metalRough.type = T.UnsignedByteType;
  const writes = targets => {
    if (main.getMRT() === targets) return;
    main.setMRT(targets);
    main.renderTarget.dispose();
    main.renderTarget.textures = main.renderTarget.textures.filter(t => t !== metalRough);
    if (targets === mirrored) main.renderTarget.textures.push(metalRough);
  };
  // every texture in the scene takes the detail the picture can show, not what one small frame could (patched TextureNode)
  const detail = F.log2(finer);
  main.contextNode = F.context({
    getTextureBias: ({ value }) => (value.generateMipmaps || value.mipmaps.length > 1 ? detail : null),
  });
  const preDepth = main.getTextureNode('depth'),
    preVel = main.getTextureNode('velocity');
  const preNormal = F.sample(uv => F.unpackRGBToNormal(main.getTextureNode('normal').sample(uv)));
  /* AO reads the depth at 32 places around every pixel, up to half a metre off: close up that is hundreds of pixels apart, and
     on a real GPU (an M1 Pro, High, one desk filling the screen) fetching them was 13.5 ms of a 19 ms frame. So it works on a
     quarter of the pixels at every level, and reads a depth picture of that size, which its cache can hold: 2.1 ms. The
     picture is the same, give or take what two runs of one version differ by (six views, at rest and sliding).
     Depth and normal come from the same one pixel of every two by two: taken apart, a slanted floor would shade itself. */
  const oneOfFour = uv => {
    const size = F.vec2(F.textureSize(preDepth, 0)).toVar();
    return uv.mul(size).sub(0.5).floor().add(0.5).div(size);
  };
  const smallDepth = F.rtt(F.vec4(preDepth.sample(oneOfFour(F.uv())).r, 0, 0, 1), null, null, {
    type: T.FloatType, // a half float tells depths apart by 6 cm only
    format: T.RedFormat,
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
    depthBuffer: false,
  });
  const aoPass = FX.ao(
    smallDepth,
    F.sample(uv => preNormal.sample(oneOfFour(uv))),
    camera,
  );
  const aoSize = aoPass.setSize;
  aoPass.setSize = function (w, h) {
    aoSize.call(this, w, h);
    this._resolutionScale.value = 1; // as large as the depth it reads: nothing to pick from four, that is done above
  };
  aoPass.samples.value = 16;
  aoPass.radius.value = 0.55;
  aoPass.thickness && (aoPass.thickness.value = 1);
  const color = main.getTextureNode('output'),
    mr = main.getTextureNode('metalrough');
  /* Low reads none of that, so it has a pass of its own that draws the lit picture and nothing else. On the shared pass
     every object would still carry normals and motion on Low, and motion is what costs the processor most per object
     (three.js then refreshes every object's data every frame): Low is where the slowest machines end up.
     Its edges are smoothed as they are drawn, by four samples a pixel (MSAA). SMAA smooths the finished picture, and a desk's
     rim or a frame thinner than a pixel is already in pieces there: it came out as a row of dashes. */
  const plain = F.pass(scene, camera, { samples: 4, resolveDepthBuffer: false }),
    plainColor = plain.getTextureNode('output');
  // the room is drawn over a see-through canvas. Whichever effect asks for a scene pass first renders it, and some first
  // resets the renderer to an opaque black clear: the room would then sit on black. So both always clear to transparent.
  const keepRGB = new T.Color();
  for (const p of [main, plain]) {
    const update = p.updateBefore;
    p.updateBefore = function (frame) {
      const r = frame.renderer,
        a = r.getClearAlpha();
      r.getClearColor(keepRGB);
      r.setClearColor(0x000000, 0);
      try {
        return update.call(this, frame);
      } finally {
        r.setClearColor(keepRGB, a);
      }
    };
  }
  // Reflections only where they read as reflections: metal (the poured floor is 0.3 metal) and near-mirror surfaces (glass,
  // black gloss). On satin paint and stone (the kitchen fronts at roughness 0.32, the marble at 0.22) the traced image,
  // blurred by roughness and traced at half resolution, came out as grey smears; those keep the environment's light.
  const ssrMask = F.max(F.smoothstep(0.15, 0.25, mr.r), F.float(1).sub(F.smoothstep(0.08, 0.16, mr.g)));
  // SSR skips a pixel with no metal in it. It is told "no metal" where the mask would throw the reflection away (visors, the
  // desks' acrylic, the plinth: a trace of metal), so no rays are traced there at all
  const ssrMetal = mr.r.mul(F.step(0.0001, ssrMask));
  const ssrPass = FX.ssr(color, preDepth, preNormal, { metalnessNode: ssrMetal, roughnessNode: mr.g, camera });
  ssrPass.quality.value = 0.5;
  ssrPass.maxDistance.value = 6;
  ssrPass.thickness.value = 0.03;
  ssrPass.intensity && (ssrPass.intensity.value = 0.9);
  ssrPass.resolutionScale = 0.5;
  // AO noise: GTAO rotates its samples by a per-pixel noise pattern. three's default keeps that pattern the same every frame,
  // so TRAA has nothing to average and the grain stays (and shows plainly while zooming, when TRAA drops history). With
  // temporal filtering the pattern changes each frame and TRAA smooths it; a light 4-tap blur takes off what is left.
  aoPass.useTemporalFiltering = true;
  // Each tap counts only as far as it lies on the same surface as the pixel (their depths agree, give or take what a slanted
  // floor changes over the distance): a plain average let the floor's contact shadow bleed over the edge of what stands on
  // it, and a white suit's brightness out onto the floor. Where no tap agrees, all four count alike, as before.
  const aoTex = aoPass.getTextureNode(),
    px = F.vec2(1.5).div(F.screenSize),
    pixel = F.uniform(0.02), // metres of the view plane under one pixel (render below)
    metres = uv => preDepth.sample(uv).r.mul(2 * REACH);
  const aoTerm = F.Fn(() => {
    const here = metres(F.screenUV).toVar(),
      near = pixel.mul(6).add(0.02).toVar(),
      sum = F.float(0).toVar(),
      weight = F.float(0).toVar();
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const uv = F.screenUV.add(px.mul(F.vec2(x, y))),
        apart = metres(uv).sub(here).abs(),
        w = F.float(1)
          .sub(F.smoothstep(near, near.mul(2), apart))
          .add(0.001)
          .toVar();
      sum.addAssign(aoTex.sample(uv).r.mul(w));
      weight.addAssign(w);
    }
    return sum.div(weight);
  })();
  // contact shadows: AO is multiplied over the lit image (the baked floor and walls are unlit, so this is how it reaches
  // them). It is not fed into the materials' lighting: there it also occludes the environment's reflection, and on the
  // satin white kitchen doors GTAO's slight slope across flat faces became dark X-shaped blotches.
  // What is left of the light in the deepest corner. In the studio it is blue, as bright as the grey it replaces: its white
  // floor and desks looked dirty round every foot.
  const cornerLight = F.uniform(new T.Vector3(0.4, 0.4, 0.4));
  const shaded = F.vec4(color.rgb.mul(F.mix(cornerLight, F.vec3(1), aoTerm)), color.a),
    ssr = ssrPass.rgb.mul(ssrMask);
  // the level comes from the graphics settings (gfx above); a slow machine steps down a level only after resolution
  let level =
    window.__debug && window.__debug.level != null ? ((gfx.mode = 'fixed'), clamp(window.__debug.level | 0, 0, 2)) : gfxStart();
  // Texels that are not finite: NaN, or past half-float range (a highlight too bright to store). The High smear was one:
  // now and then a single texel of the glossy glass partitions (roughness .05) comes out NaN in the lit frame, and glow blurs
  // it through its mip chain into a black slab with sharp edges (a third of a retina screen; measured: 1 NaN texel became
  // over 2,500 in one mip). So what glow and TRAA read is made finite first. NaN goes to 0, detected from its bits, since a
  // shader compiler may assume floats are never NaN and drop a plain x != x test; anything brighter is clamped. r187 does
  // not do this; three.js PR 35825 adds it to TRAA's input for r188.
  const finite = (v, hi = 65504) => {
    const c = F.vec4(v);
    return F.select(F.floatBitsToUint(c).bitAnd(F.uvec4(0x7fffffff)).greaterThan(F.uvec4(0x7f800000)), F.vec4(0), c.clamp(0, hi));
  };
  // Belt and braces: TRAA's resolve, which becomes its next history, is made finite too. In tests r187 already washes a NaN
  // out of its history within a few frames, but that rests on how a GPU treats NaN in min/max, which differs between GPUs.
  const keepFinite = node => {
    const setup = node.setup;
    node.setup = function (builder) {
      // r187 resolves through colorNode, the newer TRAA (see the vendor header) through fragmentNode
      const r = setup.call(this, builder),
        m = this._resolveMaterial;
      if (m && m.fragmentNode) m.fragmentNode = finite(m.fragmentNode);
      else if (m && m.colorNode) m.colorNode = finite(m.colorNode);
      return r;
    };
    return node;
  };
  /* colour grade, in linear light before the tone curve (white balance and saturation belong there): a touch warmer and a
     touch richer, since AgX greys colours out a little, and a hint more contrast. No noise, a few instructions a pixel. */
  const grade = c => (F.cdl ? F.cdl(F.vec4(c, 1), F.vec3(1.02, 1, 0.975), F.vec3(0), F.vec3(1.04), F.float(1.1)).rgb : c);
  // Only real glints glow: lit white walls, floor and doors reach 1.1-1.5 here (baked light plus sun), so the old threshold of
  // 1.05 made the whole room glow and High looked hazy next to Medium (the darkest 2 % of a kitchen close-up rose from 67 to
  // 118 of 255). 16: a lone glint glows, it does not flood the screen.
  const glow = () => (bloom = FX.bloom(finite(color, 16), 0.14, 0.3, 1.5));
  let traa = null,
    rested = 0, // frames since the view came to rest
    resetIn = 0; // kept so its history can be dropped (see resetHistory)
  let look = null; // the look the graph was built for: the studio takes no reflections
  const beauty = () => finite(F.vec4(look ? shaded.rgb : shaded.rgb.add(ssr), color.a));
  /* The scene may be drawn at fewer pixels than the screen shows (gfx.scale, see graphics.js). The frames then add up to the
     screen's own resolution: each is drawn a fraction of a pixel aside, and TAAU puts every sample where it belongs on the
     finer grid. A retina screen gets its full sharpness for the price of the smaller picture. At 1:1 TRAA does the same job. */
  let scale = 1,
    lit = null, // the picture the resolve reads
    bloom = null;
  const resolve = () => {
    lit = F.rtt(beauty());
    const node = (gfx.scale < 0.99 ? FX.taau : FX.traa)(lit, preDepth, preVel, camera);
    // what came into view from behind something at least 0.2 m nearer starts afresh; an outline is a step of 0.4 m
    node.depthThreshold = 0.2 / (2 * REACH);
    node.edgeDepthDiff = 0.4 / (2 * REACH);
    return keepFinite(node);
  };
  const setScale = () => {
    scale = gfx.scale;
    finer.value = level ? scale : 1;
    const { x, y } = renderer.getDrawingBufferSize(new T.Vector2());
    main.setResolutionScale(scale);
    aoPass.resolutionScale = 0.5 * scale;
    smallDepth.setResolutionScale(0.5 * scale);
    // reflections at half resolution on every level: on High at full resolution they were most of the frame (measured on the
    // CPU renderer: a 3.6 s High frame took 1.3 s with them at half), and the picture did not change beyond frame-to-frame noise
    // (overview and close-up: 35-37 dB against full High, the same as two full-High frames against each other)
    ssrPass.resolutionScale = 0.5 * scale;
    if (bloom) bloom.setResolutionScale(0.5 * scale);
    if (!lit) return;
    lit.setResolutionScale(scale);
    lit.renderTarget.setSize(Math.floor(x * scale), Math.floor(y * scale)); // TAAU reads its size before it is first drawn
  };
  // A shallow focus for the miniature, in metres from the plane through the orbit target. Only the far ends of the room
  // leave it: it used to begin under two metres out, and the whole overview looked hazy. The orthographic depth buffer is
  // linear. Read the resolved image so fine glass frames are stable even at the edge of focus.
  const focus = F.uniform(0); // the widest blur, in pixels
  const miniature = image => {
    const away = preDepth
      .sub(0.5)
      .mul(2 * REACH)
      .abs(); // that plane lies halfway through the depth the camera covers
    const radius = F.smoothstep(3.5, 12, away).mul(focus);
    const step = F.vec2(radius).div(F.screenSize);
    const source = traa.getTextureNode();
    return F.Fn(() => {
      const out = F.vec4(image.rgb, traa.a).toVar();
      F.If(radius.greaterThan(0.12), () => {
        let sum = traa;
        const samples = 8; // over two pixels at most, that is smooth
        for (let i = 0; i < samples; i++) {
          const r = Math.sqrt((i + 0.5) / samples),
            angle = i * 2.399963;
          const uv = F.screenUV.add(step.mul(F.vec2(Math.sin(angle) * r, Math.cos(angle) * r)));
          sum = sum.add(source.sample(uv).level(0));
        }
        out.addAssign(sum.mul(1 / (samples + 1)).sub(traa));
      });
      return out;
    })();
  };
  /* Low's picture has fewer pixels than the screen, which blurs it when it is stretched: each pixel is set off a little more
     against the four around it, never past the darkest and the brightest of them, so no edge gets a halo. */
  const crisp = tex =>
    F.Fn(() => {
      const step = F.vec2(1).div(F.vec2(tex.size())),
        here = tex.sample(F.screenUV).toVar();
      const near = [F.vec2(0, 1), F.vec2(0, -1), F.vec2(1, 0), F.vec2(-1, 0)].map(way =>
        tex.sample(F.screenUV.add(way.mul(step))).rgb.toVar(),
      );
      const low = near.reduce((a, b) => F.min(a, b), here.rgb),
        high = near.reduce((a, b) => F.max(a, b), here.rgb),
        round = near.reduce((a, b) => a.add(b)).mul(0.25);
      return F.vec4(F.clamp(here.rgb.add(here.rgb.sub(round).mul(0.6)), low, high), here.a);
    })();
  const outputs = {
    // (RCAS sharpening after TRAA was tried here: the shading audit measured more grain and flicker on High, so no)
    2: () => (traa = resolve()).add(glow()),
    1: () => (traa = resolve()),
    0: () => ((traa = null), crisp(plainColor)),
  };
  function build() {
    look = G.cobalt;
    writes(look ? matte : mirrored);
    if (look) cornerLight.value.set(0.3, 0.41, 0.72);
    else cornerLight.value.setScalar(0.4);
    const ultra = level >= 2;
    ssrPass.quality.value = ultra ? 0.8 : 0.5;
    setShadowMapSize(ultra ? 4096 : 2048);
    // keep the canvas see-through around the room. With TRAA the coverage comes from TRAA too: the raw pass alpha is
    // jittered and never averaged, so the office's outline used to crawl (the shading audit's flicker map lit it up red)
    lit = bloom = null;
    const o = outputs[level]();
    setScale();
    const picture = traa ? miniature(o) : o;
    rp.outputNode = F.vec4(grade(picture.rgb), traa ? picture.a : plainColor.a);
    rp.needsUpdate = true;
    (level ? plain : main).renderTarget.dispose(); // the scene pass this level does not draw gives its GPU memory back
  }
  build();
  /* The shaders of what is in view, built ahead of the first frame that needs them: the browser builds several at a time,
     beside the page, where a frame builds one after the other with everything standing still (some seventy when the office
     opens, and nearly as many again when Low, which has a scene pass of its own, takes over). */
  const passOf = lv => (lv ? main : plain);
  let readyFor = null, // the office last built ahead
    waiting = false;
  const ahead = lv =>
    Promise.race([passOf(lv).compileAsync(renderer), new Promise(go => setTimeout(go, 20000))]).catch(e =>
      console.warn('DMC shaders ahead:', e),
    );
  return {
    ahead,
    // does this level draw the scene through the other pass?
    turns: lv => passOf(lv) !== passOf(level),
    // a new office: true until its shaders are there
    opening(done) {
      if (readyFor === G.office) return waiting;
      readyFor = G.office;
      if (look !== G.cobalt) build(); // another office, another look: before its shaders, which depend on it
      waiting = true;
      ahead(level).then(() => {
        waiting = false;
        done();
      });
      return true;
    },
    get level() {
      return level;
    },
    set level(v) {
      v = clamp(v | 0, 0, 2);
      if (v !== level) {
        level = v;
        build();
      }
    },
    render() {
      if (look !== G.cobalt || (level && gfx.scale < 0.99 !== scale < 0.99))
        build(); // another office, another look; or TAAU for TRAA
      else if (gfx.scale !== scale) setScale();
      if (resetIn && --resetIn === 0 && traa) traa.setSize(1, 1);
      pixel.value = (camera.right - camera.left) / Math.max(0.01, camera.zoom) / Math.max(1, renderer.domElement.width * scale);
      // Keep a close-up crisp, regardless of where it is on screen.
      focus.value = G.cobalt ? (level > 1 ? 2 : 1.6) * clamp(3.2 - camera.zoom, 0, 1) : 0;
      rp.render();
    },
    // 0 while the view moves, 1 once it has rested: TRAA then keeps more history on pixels that do not move, so sub-pixel
    // detail (keyboard keys, slats, chair legs) stops shimmering under the jitter (patched TRAA, see app/vendor/patches/)
    set stillness(k) {
      rested = k ? rested + 1 : 0;
      if (traa && traa.stillness) traa.stillness.value = k;
      // the first frames at rest count for more, so the picture kept from the movement is sooner outweighed and turns sharp
      if (traa && traa.stillWeight) traa.stillWeight.value = Math.max(0.04, 1 / (rested + 12));
    },
    // TRAA blends every frame into the last; a bad frame while new models compile would linger as a dark smear.
    // A history of the wrong size is reseeded from the current frame on the next render, so shrinking it is a cheap reset.
    // It waits a few frames, so the reseed does not copy the bad frame itself.
    resetHistory(frames = 3) {
      resetIn = Math.max(resetIn, frames + 1);
    },
    get mainTarget() {
      return (level ? main : plain).renderTarget;
    },
    get passes() {
      return { ao: aoPass, ssr: ssrPass };
    }, // test hooks: the AO and reflection passes,
    get traa() {
      return traa;
    }, // the TRAA node (null on Low),
    get history() {
      return traa ? traa._historyRenderTarget : null;
    }, // what it keeps between frames,
    get resetting() {
      return resetIn > 0;
    }, // and whether it is about to be dropped
    dispose() {
      rp.dispose && rp.dispose();
    },
  };
}
let engine = null; // null: not made yet; false: the effects failed to build (plain rendering)
function ensureEngine() {
  if (engine !== null) return;
  try {
    engine = makeEngine();
  } catch (e) {
    console.warn('DMC Render off:', e);
    engine = false;
    gfxStart();
  } // without effects, Auto still trades resolution and shadows
}

export { engine, ensureEngine };
