import { gsap } from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { AdditiveBlending, PerspectiveCamera, ShaderMaterial, Vector2, Vector3 } from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { clamp, lerp, monotone, sine, ss } from '../../engine/math';
import type { ChapterFactory, FrameCtx, Viewport } from '../../engine/types';
import { EYE, SaltFlat, SLAB, SUN_DIR, SUN_R, SUN_RIGHT, aimAtSlab } from './salt-flat';

gsap.registerPlugin(SplitText);

/* ---- opening: total eclipse → diamond ring flash → high-key day (seconds) ---- */
const INTRO_END = 4.7;
const HOLD = 0.5;

function introState(tb: number) {
  const t = Math.max(0, tb - HOLD);
  const slide1 = ss(0.25, 1.25, t) * 0.045;
  const slide2 = 1 - Math.pow(1 - clamp((t - 1.25) / 2.2), 2.2);
  return {
    moonD: SUN_R * (t < 1.25 ? slide1 : lerp(0.045, 0.82, slide2)),
    bead: Math.exp(-Math.pow((t - 1.42) / 0.26, 2)) * ss(1.05, 1.3, t),
    flash: ss(1.28, 1.46, t) * (1 - ss(1.46, 1.88, t)),
    day: ss(1.35, 3.0, t),
    sweepY: clamp((t - 1.45) / 0.95),
    sweepI: t > 1.45 && t < 2.4 ? Math.sin(Math.PI * clamp((t - 1.45) / 0.95)) : 0,
    black: 1 - ss(0.0, 0.7, tb),
    rise: ss(1.9, 3.1, t),
  };
}

/* ---- walk: local progress → distance travelled toward the slab (camera z) ---- */
const walkZ = monotone([[0, 0], [0.05, -3], [0.2, -60], [0.55, -300], [0.85, -500], [1, -560]]);
/** Gentle lateral arc so the slab drifts in frame while walking. */
const walkX = (z: number) => -14 * Math.sin(Math.PI * clamp(-z / 560));
const EXIT_Z = SLAB.z + SLAB.d / 2 + 0.6;

const STAR_FS = /* glsl */`
  uniform vec2 uBead, uRes; uniform float uI; varying vec2 vUv;
  void main(){
    vec2 d = (vUv - uBead) * vec2(uRes.x / uRes.y, 1.0);
    float r = length(d), a = atan(d.y, d.x);
    float rays = pow(abs(cos(a * 3.0)), 70.0) + 0.6 * pow(abs(cos(a * 3.0 + 0.5236)), 140.0);
    float star = exp(-r * 70.0) * 3.0 + rays * exp(-r * 6.5) * 1.1 + exp(-abs(d.y) * 260.0) * exp(-abs(d.x) * 1.6) * 1.3;
    gl_FragColor = vec4(vec3(1.0, 0.94, 0.84) * star * uI, 1.0);
  }`;

const create: ChapterFactory = ctx => {
  const flat = ctx.shared('salt-flat', () => new SaltFlat(ctx.renderer));
  const camera = new PerspectiveCamera(30, 16 / 9, 0.1, 9000);
  const vp = ctx.viewport;
  const p = ctx.params;
  const T = ctx.text;
  const sec = ctx.section;

  /* diamond-ring starburst, screen space, added on top of the HDR frame */
  const starMat = new ShaderMaterial({
    uniforms: { uBead: { value: new Vector2(0.5, 0.5) }, uRes: { value: new Vector2(1, 1) }, uI: { value: 0 } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: STAR_FS,
    transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
  });
  const star = new FullScreenQuad(starMat);

  /* ---- DOM ---- */
  const q = <E extends Element = HTMLElement>(s: string) => sec.querySelector<E & Element>(s)!;
  const qa = (s: string) => [...sec.querySelectorAll<SVGTextElement>(s)];
  const wm = {
    svg: q<SVGSVGElement>('.hero-wm'),
    l: qa('.wm-l'), r: qa('.wm-r'),
    rise: [...sec.querySelectorAll<SVGGElement>('.wm-rise')],
    mirror: q<SVGGElement>('.wm-mirror'),
    clip: q<SVGRectElement>('.wm-clip'),
    reflRect: q<SVGRectElement>('.wm-refl-rect'),
    reflGrad: q<SVGLinearGradientElement>('.wm-refl-grad'),
  };
  const distEl = q('.hero-dist-v');

  // scroll-scrubbed: hero furniture leaves as the walk begins (outer wrappers only; the opening owns the inner ones)
  T.add(gsap.fromTo(q('.hero-copy'), { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: 30, ease: 'power1.in' }), 0.01, 0.07);
  T.add(gsap.fromTo(q('.hero-breadth'), { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: 24, ease: 'power1.in' }), 0.004, 0.06);
  T.add(gsap.fromTo(wm.svg, { autoAlpha: 1 }, { autoAlpha: 0, ease: 'power1.in' }), 0.03, 0.11);
  T.add(gsap.fromTo(q('.hero-skip'), { autoAlpha: 1 }, { autoAlpha: 0 }), 0, 0.02);
  T.add(gsap.fromTo(sec.querySelectorAll('.hero-dist'), { autoAlpha: 0 }, { autoAlpha: 1 }), 0.02, 0.05);
  T.add(gsap.fromTo(q('.hero-hud'), { autoAlpha: 1 }, { autoAlpha: 0 }), 0.9, 0.97);
  T.band('.hero-seam', 0.8, 1, { y: 10, fadeIn: 0.06, blur: 6 });

  // time-based opening (nav, title glyphs, sub, CTAs, breadth, HUD). Built only when it plays,
  // so preloading the hero (e.g. while scrolled further down) never hides the nav.
  let split: SplitText | null = null;
  let itl: gsap.core.Timeline | null = null;
  const buildIntro = (): gsap.core.Timeline => {
    split = SplitText.create(q('.hero-title'), { type: 'chars' });
    return gsap.timeline({ paused: true })
      .from(ctx.chrome.nav, { autoAlpha: 0, y: -10, duration: 0.9, ease: 'power2.out' }, 2.3)
      .from(split.chars, { autoAlpha: 0, filter: 'blur(10px)', y: 10, duration: 0.9, stagger: 0.035, ease: 'power2.out' }, 2.55)
      .from(q('.hero-sub'), { autoAlpha: 0, y: 10, duration: 0.8 }, 3.0)
      .from(q('.hero-ctas'), { autoAlpha: 0, y: 12, duration: 0.8 }, 3.15)
      .from(q('.hero-breadth-in'), { autoAlpha: 0, y: 10, duration: 0.9 }, 3.25)
      .from(q('.hero-hud dl'), { autoAlpha: 0, duration: 0.9 }, 3.3)
      .from(q('.hero-skip span'), { autoAlpha: 0, duration: 0.9 }, 3.6)
      .set({}, {}, INTRO_END);
  };

  /* opening clock: frozen with ?t=, skipped when deterministic or not first seen at the top */
  let introStart: number | null = null;
  let introFixed: number | null = null;
  const introTime = (f: FrameCtx): number => {
    if (introFixed === null && introStart === null) {
      if (p.t !== null) {
        introFixed = p.t;
        itl = buildIntro().seek(Math.max(0, p.t - HOLD));
      } else if (f.deterministic || f.local > 0.02) {
        introFixed = 99;
      } else {
        introStart = f.time;
        const tl = (itl = buildIntro());
        gsap.delayedCall(HOLD, () => tl.play(0));
      }
    }
    return introFixed ?? f.time - introStart!;
  };

  const v3 = new Vector3();
  const project = (x: number, y: number, z: number): [number, number] => {
    v3.set(x, y, z).project(camera);
    return [(v3.x * 0.5 + 0.5) * vp.width, (-v3.y * 0.5 + 0.5) * vp.height];
  };
  let lastDist = '';
  let lastVbW = 0, lastVbH = 0;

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
      const it = introTime(f);
      const I = introState(it);

      /* camera: walk, then (exit) push into the seam */
      let z = walkZ(u);
      let pitch = 1.9 + 2.4 * sine(u);
      if (f.exit > 0) {
        const k = sine(clamp(f.exit / 0.9));
        z = lerp(-560, EXIT_Z, Math.pow(k, 1.25));
        pitch = lerp(4.3, 0, ss(0, 0.4, f.exit));
      }
      camera.fov = 30 - 1.2 * (1 - ss(0, 3.6, it));
      camera.updateProjectionMatrix();
      aimAtSlab(camera, walkX(z), z, pitch);
      camera.updateMatrixWorld();

      /* light: the flat sinks into the slab's shadow as the camera enters the seam */
      const dim = ss(0, 0.4, f.exit);
      flat.setLight({
        day: lerp(I.day, 0.1, dim), corona: lerp(3.2, 0.6, I.day), moonOffset: I.moonD, bead: I.bead,
        sweepY: I.sweepY, sweepI: I.sweepI, time: f.time,
      });
      flat.slitUniforms.uI.value = ss(0.84, 1, u) * 0.45 + ss(0, 0.4, f.exit) * 1.4;
      flat.slitUniforms.uW.value = lerp(0.09, 0.55, ss(0.05, 0.45, f.exit));

      /* horizon + wordmark (screen space, baseline locked to the horizon) */
      const cp = camera.position;
      const [, hy] = project(cp.x + (SLAB.x - cp.x) * 50, EYE, cp.z + (SLAB.z - cp.z) * 50);
      sec.style.setProperty('--hy', `${hy.toFixed(1)}px`);
      flat.setHorizon(hy / vp.height);
      if (u < 0.12) {
        if (vp.width !== lastVbW || vp.height !== lastVbH) {
          wm.svg.setAttribute('viewBox', `0 0 ${vp.width} ${vp.height}`);
          lastVbW = vp.width; lastVbH = vp.height;
        }
        const [sl] = project(SLAB.x - SLAB.w / 2, 0, SLAB.z + SLAB.d / 2);
        const [sr] = project(SLAB.x + SLAB.w / 2, 0, SLAB.z + SLAB.d / 2);
        const fs = clamp(vp.width * 0.18, 112, 262);
        const gap = fs * 0.075 + ss(0, 0.11, u) * vp.width * 0.12;
        for (const t of wm.l) { t.setAttribute('x', `${sl - gap}`); t.setAttribute('y', `${hy}`); t.style.fontSize = `${fs}px`; }
        for (const t of wm.r) { t.setAttribute('x', `${sr + gap}`); t.setAttribute('y', `${hy}`); t.style.fontSize = `${fs}px`; }
        const riseY = ((1 - I.rise) * fs * 0.9).toFixed(1);
        for (const g of wm.rise) g.setAttribute('transform', `translate(0 ${riseY})`);
        wm.mirror.setAttribute('transform', `matrix(1 0 0 -1 0 ${(2 * hy).toFixed(1)})`);
        wm.clip.setAttribute('height', (hy + I.rise * fs * 0.4).toFixed(1));
        wm.reflRect.setAttribute('y', hy.toFixed(1));
        wm.reflRect.setAttribute('height', (fs * 0.75).toFixed(1));
        wm.reflGrad.setAttribute('y1', hy.toFixed(1));
        wm.reflGrad.setAttribute('y2', (hy + fs * 0.75).toFixed(1));
      }
      const dist = `${Math.max(0, Math.round(cp.z - (SLAB.z + SLAB.d / 2)))} m`;
      if (dist !== lastDist) { distEl.textContent = dist; lastDist = dist; }

      /* diamond-ring starburst position */
      v3.copy(SUN_DIR).addScaledVector(SUN_RIGHT, SUN_R * 0.99).multiplyScalar(1000).add(cp).project(camera);
      starMat.uniforms['uBead']!.value.set(v3.x * 0.5 + 0.5, v3.y * 0.5 + 0.5);
      starMat.uniforms['uI']!.value = I.bead;

      /* look */
      const post = f.post;
      post.bloomThreshold = 2.0;
      post.bloomStrength = 0.5;
      post.bloomRadius = 0;
      post.halation = 0.1;
      post.flash = I.flash;
      post.black = I.black;
    },

    render(r, target) {
      flat.render(r, camera, target);
      if (starMat.uniforms['uI']!.value > 0.001) star.render(r);
    },

    dispose() {
      itl?.kill();
      split?.revert();
      star.dispose();
      starMat.dispose();
    },
  };
};

export default create;
