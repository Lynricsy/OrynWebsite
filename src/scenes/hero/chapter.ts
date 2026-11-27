import { gsap } from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { AdditiveBlending, PerspectiveCamera, ShaderMaterial, Vector2, Vector3 } from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { clamp, DEG, lerp, monotone, ss } from '../../engine/math';
import type { ChapterFactory, FrameCtx, Viewport } from '../../engine/types';
import { GATE_POSE } from '../overview/layout';
import { StoneField } from '../overview/stones';
import { EYE, SaltFlat, SLAB, SUN_DIR, SUN_R, SUN_RIGHT, type FlatLook } from './salt-flat';

gsap.registerPlugin(SplitText);

/* ---- opening (seconds): black → totality (corona, horizon dusk) → Baily's beads → diamond ring → day ---- */
const HOLD = 0.2;
const INTRO_END = 3.7;

function introState(tb: number) {
  const t = Math.max(0, tb - HOLD);
  const slide1 = ss(0.0, 1.0, t) * 0.05;
  const slide2 = 1 - Math.pow(1 - clamp((t - 1.0) / 1.7), 2.2);
  return {
    moonD: SUN_R * (t < 1.0 ? slide1 : lerp(0.05, 0.82, slide2)),
    bead: Math.exp(-Math.pow((t - 1.1) / 0.2, 2)) * ss(0.7, 1.0, t),
    flash: ss(1.0, 1.13, t) * (1 - ss(1.13, 1.5, t)),
    day: ss(1.06, 2.4, t),
    sweepY: clamp((t - 1.12) / 0.8),
    sweepI: t > 1.12 && t < 1.92 ? Math.sin(Math.PI * clamp((t - 1.12) / 0.8)) : 0,
    black: 1 - ss(0.0, 0.55, tb),
    rise: ss(1.45, 2.5, t),
  };
}

/* ---- scroll: the first screen holds, then the camera lifts off and glides ~490 m into the stone ring ---- */
const LIFT = 0.05;
const flyK = monotone([[0, 0], [LIFT, 0], [0.2, 0.06], [0.75, 0.86], [1, 1]]);
const flyY = monotone([[0, EYE], [0.2, 3.2], [0.55, 7.5], [0.85, 3.0], [1, GATE_POSE.y]]);
const START = { x: 0, z: 0 };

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
  const field = ctx.shared('stone-field', () => new StoneField(flat));
  const camera = new PerspectiveCamera(30, 16 / 9, 0.1, 9000);
  const vp = ctx.viewport;
  const p = ctx.params;
  const T = ctx.text;
  const sec = ctx.section;
  const look: FlatLook = {
    light: { day: 1, corona: 1, moonOffset: SUN_R * 0.82, bead: 0, sweepY: 0, sweepI: 0, time: 0 },
    horizon: 0.5,
    slit: [0, 0.09],
  };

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
    split: q<SVGGElement>('.wm-split'),
    l: qa('.wm-l'), r: qa('.wm-r'),
    rise: [...sec.querySelectorAll<SVGGElement>('.wm-rise')],
    mirror: q<SVGGElement>('.wm-mirror'),
    clip: q<SVGRectElement>('.wm-clip'),
    reflRect: q<SVGRectElement>('.wm-refl-rect'),
    reflGrad: q<SVGLinearGradientElement>('.wm-refl-grad'),
  };
  const distEl = q('.hero-dist-v');
  const altEl = q('.hero-alt-v');
  const brand = ctx.chrome.nav.querySelector<HTMLElement>('.brand');

  // scroll-scrubbed: furniture leaves as the lift-off begins (outer wrappers only; the opening owns the inner ones)
  T.add(gsap.fromTo(q('.hero-copy-main'), { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: 30, ease: 'power1.in' }), 0.008, 0.06);
  // the product category stays through the lift-off (brand + landscape alone don't say what this is), growing a
  // little once it stands alone, then rises away
  T.add(gsap.fromTo(q('.hero-cat'), { '--cat-k': 0 }, { '--cat-k': 1, ease: 'power1.inOut' }), 0.02, 0.08);
  // 主文案让位后，中文品类行接在英文注记下方浮现，一直留到镜头进入碑林（约 0.4）
  T.add(gsap.fromTo(q('.hero-cat-zh'), { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, ease: 'power2.out' }), 0.05, 0.09);
  T.add(gsap.fromTo(q('.hero-cat'), { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: -18, ease: 'power1.in' }), 0.36, 0.42);
  T.add(gsap.fromTo(q('.hero-breadth'), { autoAlpha: 1, y: 0 }, { autoAlpha: 0, y: 24, ease: 'power1.in' }), 0.004, 0.05);
  T.add(gsap.fromTo(q('.hero-skip'), { autoAlpha: 1 }, { autoAlpha: 0 }), 0, 0.02);
  T.add(gsap.fromTo(sec.querySelectorAll('.hero-dist'), { autoAlpha: 0 }, { autoAlpha: 1 }), 0.02, 0.06);
  T.add(gsap.fromTo(q('.hero-hud'), { autoAlpha: 1 }, { autoAlpha: 0 }), 0.88, 0.97);

  // time-based opening (nav, title glyphs, sub, CTAs, breadth, HUD). Built only when it plays,
  // so preloading the hero (e.g. while scrolled further down) never hides the nav.
  let split: SplitText | null = null;
  let itl: gsap.core.Timeline | null = null;
  let delayed: gsap.core.Tween | null = null;
  const buildIntro = (): gsap.core.Timeline => {
    split = SplitText.create(q('.hero-title'), { type: 'chars' });
    return gsap.timeline({ paused: true })
      .from(ctx.chrome.nav, { autoAlpha: 0, y: -10, duration: 0.8, ease: 'power2.out' }, 1.75)
      .from(q('.hero-kicker'), { autoAlpha: 0, y: 8, duration: 0.7 }, 1.9)
      .from(split.chars, { autoAlpha: 0, filter: 'blur(10px)', y: 10, duration: 0.8, stagger: 0.028, ease: 'power2.out' }, 1.95)
      .from(q('.hero-sub'), { autoAlpha: 0, y: 10, duration: 0.7 }, 2.35)
      .from(q('.hero-ctas'), { autoAlpha: 0, y: 12, duration: 0.7 }, 2.5)
      .from(q('.hero-breadth-in'), { autoAlpha: 0, y: 10, duration: 0.8 }, 2.6)
      .from(q('.hero-hud dl'), { autoAlpha: 0, duration: 0.8 }, 2.7)
      .from(q('.hero-skip span'), { autoAlpha: 0, duration: 0.8 }, 2.9)
      .set({}, {}, INTRO_END);
  };

  /* opening clock: frozen with ?t=, skipped when deterministic / not first seen at the top / on any input */
  let introStart: number | null = null;
  let introFixed: number | null = null;
  const skipEvents = ['wheel', 'keydown', 'pointerdown', 'touchstart'] as const;
  const skip = () => {
    if (introFixed !== null) return;
    introFixed = 99;
    delayed?.kill();
    itl?.progress(1);
    for (const e of skipEvents) window.removeEventListener(e, skip);
  };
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
        delayed = gsap.delayedCall(HOLD, () => tl.play(0));
        for (const e of skipEvents) window.addEventListener(e, skip, { passive: true });
      }
    }
    if (introFixed === null && f.local > 0.004) skip();
    return introFixed ?? f.time - introStart!;
  };

  const v3 = new Vector3();
  const project = (x: number, y: number, z: number): [number, number] => {
    v3.set(x, y, z).project(camera);
    return [(v3.x * 0.5 + 0.5) * vp.width, (-v3.y * 0.5 + 0.5) * vp.height];
  };
  let lastDist = '', lastAlt = '';
  /** The 18 stones rise from the salt during the glide (the first screen is the bare flat and the slab). */
  let rise = 0;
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

      /* camera: first-screen frame, then lift off and glide into the ring, landing on the overview's first pose */
      const k = flyK(u);
      const x = lerp(START.x, GATE_POSE.x, k);
      const z = lerp(START.z, GATE_POSE.z, k);
      // portrait screens: widen, tilt down and yaw toward the sun so eclipse + slab sit centred with room below
      // the horizon for the copy; eased out during the lift so the glide still lands on the overview's pose
      const nar = ss(1.0, 0.6, vp.width / vp.height) * (1 - ss(LIFT, 0.35, u));
      camera.fov = 30 + 12 * nar - 1.2 * (1 - ss(0, 2.6, it));
      camera.updateProjectionMatrix();
      // aim at the slab (pitch rising a little as we lift), then hand over to the overview's opening look target
      const pitch = (1.9 + 1.6 * ss(LIFT, 0.5, u) - 6.3 * nar) * DEG;
      const reach = Math.hypot(SLAB.x - x, SLAB.z - z);
      const ay = EYE + Math.tan(pitch) * reach;
      const ax = SLAB.x - Math.tan(1.5 * DEG) * reach * nar;
      const land = ss(0.7, 1, u);
      camera.position.set(x, flyY(u), z);
      camera.lookAt(lerp(ax, GATE_POSE.lookX, land), lerp(ay, GATE_POSE.lookY, land), lerp(SLAB.z, GATE_POSE.lookZ, land));
      camera.updateMatrixWorld();

      /* light */
      const L = look.light;
      L.day = I.day; L.corona = lerp(1.25, 0.6, I.day); L.moonOffset = I.moonD; L.bead = I.bead;
      L.sweepY = I.sweepY; L.sweepI = I.sweepI; L.time = f.time;
      look.slit = [0.3 * ss(0.4, 1, u), 0.09];
      rise = ss(0.1, 0.66, u);

      /* horizon + wordmark (screen space, baseline locked to the horizon) */
      const cp = camera.position;
      const [, hy] = project(cp.x + (SLAB.x - cp.x) * 50, cp.y, cp.z + (SLAB.z - cp.z) * 50);
      sec.style.setProperty('--hy', `${hy.toFixed(1)}px`);
      look.horizon = hy / vp.height;
      if (u < 0.16) {
        if (vp.width !== lastVbW || vp.height !== lastVbH) {
          wm.svg.setAttribute('viewBox', `0 0 ${vp.width} ${vp.height}`);
          lastVbW = vp.width; lastVbH = vp.height;
        }
        const [sl] = project(SLAB.x - SLAB.w / 2, 0, SLAB.z + SLAB.d / 2);
        const [sr] = project(SLAB.x + SLAB.w / 2, 0, SLAB.z + SLAB.d / 2);
        const fs = clamp(vp.width * 0.18, 84, 262);
        // the slab splits the wordmark: halves part, then the mark retreats into the header brand
        const part = ss(0.012, 0.1, u);
        const gap = fs * 0.075 + part * vp.width * 0.16;
        for (const t of wm.l) { t.setAttribute('x', `${sl - gap}`); t.setAttribute('y', `${hy}`); t.style.fontSize = `${fs}px`; }
        for (const t of wm.r) { t.setAttribute('x', `${sr + gap}`); t.setAttribute('y', `${hy}`); t.style.fontSize = `${fs}px`; }
        const riseY = ((1 - I.rise) * fs * 0.9).toFixed(1);
        // 字标刚冒出地平线时只露一段弧，会读成黑色残影；升起过程中同步淡入
        const riseOp = ss(0.3, 0.85, I.rise).toFixed(3);
        for (const g of wm.rise) { g.setAttribute('transform', `translate(0 ${riseY})`); g.style.opacity = riseOp; }
        wm.mirror.setAttribute('transform', `matrix(1 0 0 -1 0 ${(2 * hy).toFixed(1)})`);
        wm.clip.setAttribute('height', (hy + I.rise * fs * 0.4).toFixed(1));
        wm.reflRect.setAttribute('y', hy.toFixed(1));
        wm.reflRect.setAttribute('height', (fs * 0.75).toFixed(1));
        wm.reflGrad.setAttribute('y1', hy.toFixed(1));
        wm.reflGrad.setAttribute('y2', (hy + fs * 0.75).toFixed(1));
        // scale about the header brand so the mark visibly shrinks back into it
        const sc = lerp(1, 0.12, ss(0.05, 0.14, u));
        const bx = brand ? brand.offsetLeft + 40 : 60, by = brand ? brand.offsetTop + 38 : 38;
        wm.split.setAttribute('transform', `translate(${(bx * (1 - sc)).toFixed(1)} ${(by * (1 - sc)).toFixed(1)}) scale(${sc.toFixed(3)})`);
      }
      wm.svg.style.opacity = (1 - ss(0.07, 0.14, u)).toFixed(3);
      const dist = `${Math.max(0, Math.round(-(SLAB.z + SLAB.d / 2 - cp.z)))} m`;
      if (dist !== lastDist) { distEl.textContent = dist; lastDist = dist; }
      const alt = `${cp.y.toFixed(1)} m`;
      if (alt !== lastAlt) { altEl.textContent = alt; lastAlt = alt; }

      /* diamond-ring starburst position */
      v3.copy(SUN_DIR).addScaledVector(SUN_RIGHT, SUN_R * 0.99).multiplyScalar(1000).add(cp).project(camera);
      starMat.uniforms['uBead']!.value.set(v3.x * 0.5 + 0.5, v3.y * 0.5 + 0.5);
      starMat.uniforms['uI']!.value = I.bead;

      /* look */
      const post = f.post;
      post.bloomThreshold = 2.0;
      post.bloomStrength = 0.5;
      post.bloomRadius = 0.2;
      post.halation = 0.1;
      post.flash = I.flash;
      post.black = I.black;
      post.vignette = 0.26;
      // a breath of speed in mid-flight
      post.aberration = 1.2 * ss(0.2, 0.45, u) * (1 - ss(0.65, 0.9, u));
    },

    render(r, target) {
      field.setRise(rise);
      field.glow.fill(0);
      field.commitGlow();
      flat.render(r, camera, target, look);
      if (starMat.uniforms['uI']!.value > 0.001) star.render(r);
    },

    dispose() {
      skip();
      itl?.kill();
      split?.revert();
      star.dispose();
      starMat.dispose();
    },
  };
};


export default create;
