import { AdditiveBlending, PerspectiveCamera, ShaderMaterial, Vector2, Vector3 } from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { clamp, lerp, ss } from '../../engine/math';
import type { ChapterFactory, Viewport } from '../../engine/types';
import { EYE, SaltFlat, SLAB, SUN_DIR, SUN_R, SUN_RIGHT, aimAtSlab, type FlatLook } from '../hero/salt-flat';

/** Diamond-ring starburst (same optics as the opening), screen space, added over the HDR frame. */
const STAR_FS = /* glsl */`
  uniform vec2 uBead, uRes; uniform float uI; varying vec2 vUv;
  void main(){
    vec2 d = (vUv - uBead) * vec2(uRes.x / uRes.y, 1.0);
    float r = length(d), a = atan(d.y, d.x);
    float rays = pow(abs(cos(a * 3.0)), 70.0) + 0.6 * pow(abs(cos(a * 3.0 + 0.5236)), 140.0);
    float star = exp(-r * 70.0) * 3.0 + rays * exp(-r * 6.5) * 1.1 + exp(-abs(d.y) * 260.0) * exp(-abs(d.x) * 1.6) * 1.3;
    gl_FragColor = vec4(vec3(1.0, 0.94, 0.84) * star * uI, 1.0);
  }`;

/** Where the descent along the umbra axis starts: high over the flat, in front of the slab, looking down at it. */
const HIGH = new Vector3(0, 1500, 380);
const SLAB_MID = new Vector3(SLAB.x, 40, SLAB.z);
/** Dawn: the sun half out from behind the moon (◐) over the slab (|). */
const DAWN = { day: 0.5, moonOffset: SUN_R * 1.02, corona: 0.9 };

/**
 * 终 · finale — back at the opening's camera. During t-syzygy (enter) the camera falls out of the umbra
 * down onto the flat in totality, the diamond ring flashes again, and the day settles at dawn: ◐|.
 */
const create: ChapterFactory = ctx => {
  const flat = ctx.shared('salt-flat', () => new SaltFlat(ctx.renderer));
  const camera = new PerspectiveCamera(30, 16 / 9, 0.1, 9000);
  const sec = ctx.section;
  const T = ctx.text;

  const starMat = new ShaderMaterial({
    uniforms: { uBead: { value: new Vector2(0.5, 0.5) }, uRes: { value: new Vector2(1, 1) }, uI: { value: 0 } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: STAR_FS,
    transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
  });
  const star = new FullScreenQuad(starMat);

  /* copy all quick-start commands */
  const copyBtn = sec.querySelector<HTMLButtonElement>('.fi-copy-btn')!;
  const cmds = [...sec.querySelectorAll('.fi-card pre code')].map(c => c.textContent ?? '').join('\n');
  const onCopy = () => {
    void navigator.clipboard?.writeText(cmds).then(() => {
      copyBtn.textContent = '已复制';
      copyBtn.dataset['done'] = '1';
    });
  };
  copyBtn.addEventListener('click', onCopy);

  T.band('.fi-copy .kicker', 0.03, 1);
  T.rise('.fi-h', 0.04, { span: 0.1 });
  T.band('.fi-sub', 0.09, 1, { y: 10 });
  T.band('.fi-ctas', 0.12, 1, { y: 10 });
  // the card arrives by position; its opacity ramp is near-instant so its locked dark base never shows the horizon through
  T.band('.fi-card', 0.14, 1, { y: 36, fadeIn: 0.012 });

  const look: FlatLook = {
    light: { day: DAWN.day, corona: DAWN.corona, moonOffset: DAWN.moonOffset, bead: 0, sweepY: 0, sweepI: 0, time: 0 },
    slit: [0.25, 0.09],
  };
  const pos = new Vector3();
  const tgt = new Vector3();
  const v3 = new Vector3();

  return {
    scene: flat.scene,
    camera,
    ready: flat.ready,

    resize(v: Viewport) {
      camera.aspect = v.width / v.height;
      camera.updateProjectionMatrix();
      flat.resize(v);
      starMat.uniforms['uRes']!.value.set(v.width, v.height);
    },

    update(u, f) {
      const e = f.enter;
      const l = look.light;
      l.time = f.time;
      /* camera: fall out of the umbra (high, looking down at the slab) onto the opening's pose */
      if (e < 1) {
        const k = ss(0.6, 0.92, e);
        const h = Math.exp(lerp(Math.log(HIGH.y), Math.log(EYE), Math.pow(k, 0.8)));
        pos.set(0, h, lerp(HIGH.z, 0, ss(0.6, 0.9, e)));
        aimAtSlab(camera, 0, 0, 1.9);
        camera.getWorldDirection(v3);
        tgt.copy(SLAB_MID).lerp(v3.multiplyScalar(600).add(camera.position), ss(0.72, 0.93, e));
        camera.position.copy(pos);
        camera.up.set(0, 1, 0);
        camera.lookAt(tgt);
      } else {
        aimAtSlab(camera, 0, 0, 1.9 + 0.25 * u);
      }
      camera.updateMatrixWorld();

      /* light: totality → diamond ring (bead + white flash) → dawn */
      const ring = ss(0.86, 0.95, e);
      const after = ss(0.93, 1, e);
      l.moonOffset = lerp(0, SUN_R * 0.82, ring) + (DAWN.moonOffset - SUN_R * 0.82) * after;
      l.bead = Math.exp(-Math.pow((e - 0.925) / 0.03, 2)) * (e < 1 ? 1 : 0);
      l.corona = lerp(3.2, DAWN.corona, after);
      l.day = lerp(0, DAWN.day, ss(0.93, 1, e));
      l.sweepY = clamp((e - 0.93) / 0.07);
      l.sweepI = e > 0.93 && e < 1 ? Math.sin(Math.PI * clamp((e - 0.93) / 0.07)) : 0;
      look.slit = [lerp(1.2, 0.25, ss(0.9, 1, e)), 0.09];

      v3.copy(SUN_DIR).addScaledVector(SUN_RIGHT, SUN_R * 0.99).multiplyScalar(1000).add(camera.position).project(camera);
      starMat.uniforms['uBead']!.value.set(v3.x * 0.5 + 0.5, v3.y * 0.5 + 0.5);
      starMat.uniforms['uI']!.value = l.bead * (v3.z < 1 ? 1 : 0);

      const p = f.post;
      p.bloomThreshold = 2.0;
      p.bloomStrength = 0.5;
      p.bloomRadius = 0;
      p.halation = 0.14;
      p.flash = ss(0.9, 0.935, e) * (1 - ss(0.935, 0.99, e));
      p.vignette = 0.3;
      p.gain = [1.04, 0.98, 0.92];
    },

    render(r, target) {
      flat.render(r, camera, target, look);
      if (starMat.uniforms['uI']!.value > 0.001) star.render(r);
    },

    dispose() {
      copyBtn.removeEventListener('click', onCopy);
      star.dispose();
      starMat.dispose();
    },
  };
};

export default create;
