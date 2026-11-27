import type { IUniform } from 'three';
import type { FrameCtx } from './types';
import type { PostParams } from './post';
import { clamp, ss } from './math';

/**
 * A transition owns a scroll range between two chapters. Both chapters render into their own HDR
 * targets (A frozen at local=1 with frame.exit = t, B at local=0 with frame.enter = t); the transition
 * shader composites them. Everything is a pure function of t, so scrubbing backwards just works.
 *
 * GLSL contract: define `vec3 transition(vec2 uv)`. Available:
 *   vec3 getA(vec2 uv), vec3 getB(vec2 uv)   linear HDR colour of each chapter
 *   uniform float uT                         0..1 transition progress
 *   uniform vec2  uRes                       drawing-buffer px
 *   uniform float uAspect                    width / height
 *   uniform float uTime                      shader clock (frozen in deterministic mode)
 *   + your own `uniforms` (declare them yourself in the GLSL).
 */
export interface TransitionDef {
  /** Name shown in the debug bar (e.g. 'mask:slit'). */
  kind: string;
  glsl: string;
  uniforms?: Record<string, IUniform>;
  /**
   * Per-frame hook: set your uniforms and adjust post (already mixed A→B by weight(t)).
   * `frame` is B's frame context (enter = t).
   */
  update?(t: number, uniforms: Record<string, IUniform>, post: PostParams, frame: FrameCtx): void;
  /** A→B weight for PostParams mixing and the nav theme (default smoothstep 0.3..0.7). */
  weight?(t: number): number;
  /** Opacity of A's and B's DOM text + vitrine layers (default A out over 0..0.35, B in over 0.65..1). */
  dom?(t: number): [number, number];
  /**
   * CSS clip-path for B's DOM layers (text + vitrines) so DOM is revealed by the same shape as the
   * WebGL mask. Return null for no clipping. `aspect` = width / height.
   */
  clipB?(t: number, aspect: number): string | null;
}

/** Registry entry for a transition: def + its own scroll length. */
export interface TransitionEntry {
  transition: TransitionDef;
  /** Scroll length in vh. */
  length: number;
  /** Optional explicit id for ?ch= (default `<from>--<to>`). */
  id?: string;
}

const defaultWeight = (t: number) => ss(0.3, 0.7, t);
const defaultDom = (t: number): [number, number] => [1 - ss(0, 0.35, t), ss(0.65, 1, t)];
export const transitionWeight = (d: TransitionDef, t: number) => (d.weight ?? defaultWeight)(t);
export const transitionDom = (d: TransitionDef, t: number) => (d.dom ?? defaultDom)(t);

/* ---------------------------------------------------------------------------------------------- */

export interface FlashOptions {
  /** Where A is swapped for B under full white (default 0.5). */
  peak?: number;
  /** Span before/after the peak that ramps exposure (default 0.32 / 0.45). */
  rise?: number;
  fall?: number;
}

/** Exposure blows out to paper white, cut under the white, B decays back from over-exposure. */
export function flash(o: FlashOptions = {}): TransitionDef {
  const peak = o.peak ?? 0.5, rise = o.rise ?? 0.32, fall = o.fall ?? 0.45;
  return {
    kind: 'flash',
    uniforms: { uPeak: { value: peak }, uRise: { value: rise }, uFall: { value: fall } },
    glsl: /* glsl */`
      uniform float uPeak, uRise, uFall;
      vec3 transition(vec2 uv){
        float ea = clamp((uT - (uPeak - uRise)) / uRise, 0.0, 1.0);
        float eb = clamp(1.0 - (uT - uPeak) / uFall, 0.0, 1.0);
        vec3 a = getA(uv) * (1.0 + 5.0 * ea * ea * ea);
        vec3 b = getB(uv) * (1.0 + 5.0 * eb * eb * eb);
        return uT < uPeak ? a : b;
      }`,
    update(t, _u, post) {
      const f = ss(peak - rise, peak, t) * (1 - ss(peak, peak + fall, t));
      post.flash = Math.max(post.flash, f);
    },
    weight: t => (t < peak ? 0 : 1),
    dom: t => [1 - ss(0, peak * 0.6, t), ss(peak + fall * 0.6, 1, t)],
  };
}

export interface MaskOptions {
  /** 'slit' = vertical seam widening (碑缝), 'circle' = iris/aperture, 'diamond' = rotated square. */
  shape?: 'slit' | 'circle' | 'diamond';
  /** Shape origin in uv (0..1, y up). Default centre. */
  center?: [number, number];
  /** HDR colour of the glowing rim (linear). Default seam cyan-white. */
  rim?: [number, number, number];
  /** Rim width in uv-height units (default 0.012). */
  rimWidth?: number;
  /** Refractive push of A near the rim (default 1). */
  distort?: number;
  /** Peak over-exposure flash mid-way (0 = none, default 0.35). */
  flash?: number;
  /** Exponent of the opening curve: >1 starts slow (default 2.2). */
  curve?: number;
}

/** B is revealed inside a growing shape cut through A, with a hot rim and refraction at the edge. */
export function mask(o: MaskOptions = {}): TransitionDef {
  const shape = o.shape ?? 'slit';
  const flashAmt = o.flash ?? 0.35;
  const curve = o.curve ?? 2.2;
  const [cx, cy] = o.center ?? [0.5, 0.5];
  return {
    kind: `mask:${shape}`,
    uniforms: {
      uShape: { value: { slit: 0, circle: 1, diamond: 2 }[shape] },
      uC: { value: [cx, cy] },
      uRim: { value: o.rim ?? [1.4, 2.6, 2.75] },
      uRimW: { value: o.rimWidth ?? 0.012 },
      uDist: { value: o.distort ?? 1 },
      uCurve: { value: curve },
    },
    glsl: /* glsl */`
      uniform int uShape; uniform vec2 uC; uniform vec3 uRim; uniform float uRimW, uDist, uCurve;
      float shapeD(vec2 p, float s){
        if (uShape == 0) return abs(p.x) - s * (uAspect * 0.5 + 0.1);
        if (uShape == 1) return length(p) - s * (length(vec2(uAspect, 1.0)) * 0.5 + 0.1);
        return (abs(p.x) + abs(p.y)) - s * (uAspect * 0.5 + 0.6);
      }
      vec3 transition(vec2 uv){
        float e = pow(smoothstep(0.0, 1.0, uT), uCurve);
        vec2 p = (uv - uC) * vec2(uAspect, 1.0);
        float d = shapeD(p, e);
        vec2 eps = vec2(0.002, 0.0);
        vec2 n = normalize(vec2(shapeD(p + eps.xy, e) - d, shapeD(p + eps.yx, e) - d) + 1e-6);
        float near = exp(-max(d, 0.0) / 0.05);
        vec2 ua = uv + n / vec2(uAspect, 1.0) * near * 0.018 * uDist * (1.0 - e);
        float k = 1.0 - smoothstep(-0.0015, 0.0015, d);
        vec3 col = mix(getA(ua), getB(uv), k);
        float rimI = sin(3.14159 * clamp(uT * 1.15, 0.0, 1.0));
        col += uRim * (exp(-abs(d) / uRimW) + 0.25 * exp(-abs(d) / (uRimW * 8.0))) * rimI;
        return col;
      }`,
    update(t, _u, post) {
      if (flashAmt > 0) post.flash = Math.max(post.flash, flashAmt * Math.sin(Math.PI * clamp((t - 0.25) / 0.5)) ** 2);
    },
    // B's DOM waits until the opening is wide enough to read; it is clipped to the same shape
    dom: t => [1 - ss(0, 0.3, t), ss(0.2, 0.45, t)],
    // same opening curve as the GLSL, expressed as a CSS shape (units: % of width / vh)
    clipB(t, aspect) {
      const e = Math.pow(ss(0, 1, t), curve);
      if (e >= 0.999) return null;
      const X = cx * 100, Y = (1 - cy) * 100;
      if (shape === 'slit') {
        const half = (e * (aspect * 0.5 + 0.1)) / aspect;
        return `inset(0% ${Math.max(0, (1 - cx - half) * 100).toFixed(3)}% 0% ${Math.max(0, (cx - half) * 100).toFixed(3)}%)`;
      }
      if (shape === 'circle') return `circle(${(e * (Math.hypot(aspect, 1) * 0.5 + 0.1) * 100).toFixed(3)}vh at ${X}% ${Y}%)`;
      const s = (e * (aspect * 0.5 + 0.6) * 100).toFixed(3);
      return `polygon(calc(${X}% - ${s}vh) ${Y}%, ${X}% calc(${Y}% - ${s}vh), calc(${X}% + ${s}vh) ${Y}%, ${X}% calc(${Y}% + ${s}vh))`;
    },
  };
}

export interface DiveOptions {
  /** Ripple amplitude on the surface line (default 1). */
  waves?: number;
  /** Colour B is tinted with right below the surface (linear multiplier). */
  water?: [number, number, number];
}

/**
 * Mirror dive: the camera sinks through a mirror surface. A water line sweeps up the frame; above it A,
 * below it A's upside-down reflection dissolving into B (seen through rippling water), meniscus glint on the line.
 */
export function dive(o: DiveOptions = {}): TransitionDef {
  return {
    kind: 'dive',
    uniforms: { uWaves: { value: o.waves ?? 1 }, uWater: { value: o.water ?? [0.72, 0.9, 1.0] } },
    glsl: /* glsl */`
      uniform float uWaves; uniform vec3 uWater;
      vec3 transition(vec2 uv){
        float e = smoothstep(0.0, 1.0, uT);
        float line = mix(-0.06, 1.06, e);
        float w = (sin(uv.x * 41.0 + uTime * 2.1) * 0.0035 + sin(uv.x * 13.0 - uTime * 1.3 + uv.y * 4.0) * 0.006) * uWaves;
        float d = uv.y - (line + w);
        vec3 col;
        if (d > 0.0) {
          col = getA(vec2(uv.x, uv.y - e * 0.18));
        } else {
          float depth = -d;
          vec2 rip = vec2(w * 3.0, w * 1.5) * (1.0 - e) * 4.0;
          vec3 refl = getA(vec2(uv.x + rip.x, clamp(2.0 * line - uv.y - e * 0.18, 0.0, 1.0)));
          vec3 b = getB(uv + rip) * mix(uWater, vec3(1.0), smoothstep(0.0, 0.5, depth) * e + e * e);
          float fres = exp(-depth * 7.0) * (1.0 - e * 0.6);
          col = mix(b, refl * vec3(0.85, 0.93, 1.0), fres);
        }
        col += vec3(1.2, 1.15, 1.05) * exp(-abs(d) * 420.0) * 1.6 * (1.0 - e * e);
        return col;
      }`,
    weight: t => ss(0.35, 0.8, t),
    dom: t => [1 - ss(0, 0.3, t), ss(0.7, 1, t)],
  };
}
