import { clamp, ss } from '../../engine/math';
import type { TransitionDef } from '../../engine/transitions';

/** Radius (frame-height units) of the oculus opening at the screen centre where both sides meet it. */
const R0 = 0.2;
/** The aperture: closed until B's oculus has replaced A's, then opens past the frame corners. */
const aperture = (t: number, aspect: number): number => {
  const open = ss(0.44, 0.96, t);
  return R0 + (Math.hypot(aspect, 1) * 0.5 + 0.12 - R0) * Math.pow(open, 1.7);
};

/**
 * T4 t-oculus · 仰望天井 (files → takeover, E4 → E5).
 *
 * A side (files' exit): the camera cranes in under the rotunda's oculus and tilts up until the eclipsed
 * sun sits dead centre; the light column floods. B side (takeover's entry) opens looking straight up its
 * own oculus at the same place and nearly the same size. The composite: light shafts stream out of the
 * oculus (a radial bright-pass blur), gold dust drifts through them and stains the frame, B takes over
 * inside the oculus disc first, then the disc opens out with a hot gold rim — we climb out of the dark
 * gallery into the gold room.
 */
export function tOculus(): TransitionDef {
  return {
    kind: 't-oculus',
    uniforms: { uR0: { value: R0 } },
    glsl: /* glsl */`
      uniform float uR0;
      float h21(vec2 p){ p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
      // motes in the light column: a few per cell, soft, falling away from the oculus as the light pours in
      float motes(vec2 p, float scale, float drift){
        vec2 q = p * scale + vec2(0.0, drift);
        vec2 id = floor(q), f = fract(q) - 0.5;
        vec2 o = vec2(h21(id), h21(id + 7.1)) - 0.5;
        float d = length(f - o * 0.6);
        float on = step(0.8, h21(id + 3.3));
        return on * smoothstep(0.16, 0.0, d) * (0.3 + 0.7 * h21(id + 1.9));
      }
      vec3 transition(vec2 uv){
        vec2 c = vec2(0.5);
        vec2 p = (uv - c) * vec2(uAspect, 1.0);
        float r = length(p);
        vec3 a = getA(uv), b = getB(uv);

        // aperture: B inside the oculus first, then the opening widens past the corners
        float open = smoothstep(0.44, 0.96, uT);
        float rad = uR0 + (length(vec2(uAspect, 1.0)) * 0.5 + 0.12 - uR0) * pow(open, 1.7);
        float inB = smoothstep(0.34, 0.46, uT);
        float k = (1.0 - smoothstep(rad - 0.006, rad + 0.006, r)) * inB;
        vec3 col = mix(a, b, k);

        // light shafts: bright-pass radial blur toward the oculus of whichever side is on top
        float shaft = sin(3.14159 * clamp((uT - 0.12) / 0.84, 0.0, 1.0));
        vec3 rays = vec3(0.0);
        for (int i = 1; i <= 8; i++) {
          vec2 q = c + (uv - c) * (1.0 - float(i) * 0.045 * shaft);
          vec3 s = uT < 0.5 ? getA(q) : getB(q);
          rays += max(s - vec3(0.7), vec3(0.0));
        }
        vec3 GOLD = vec3(1.0, 0.78, 0.42);
        col += GOLD * dot(rays, vec3(0.3333)) * 0.07 * shaft;

        // gold dust only inside the shaft of light, and a warm stain spreading from the centre
        float column = exp(-r * r / 0.09);
        float dust = motes(p, 26.0, -uT * 3.0 + r * 4.0) + motes(p + 3.7, 15.0, -uT * 2.0) * 0.8;
        float dustAmt = sin(3.14159 * clamp((uT - 0.08) / 0.9, 0.0, 1.0));
        col += GOLD * dust * dustAmt * 1.4 * column;
        float stain = dustAmt * (0.18 + 0.3 * exp(-r * 2.4));
        col = mix(col, col * vec3(1.18, 0.96, 0.66) + GOLD * 0.012, stain);

        // the opening's hot rim
        float rimI = smoothstep(0.4, 0.48, uT) * (1.0 - smoothstep(0.85, 1.0, uT));
        col += vec3(1.7, 1.25, 0.65) * (exp(-abs(r - rad) / 0.007) + 0.15 * exp(-abs(r - rad) / 0.05)) * rimI;
        return col;
      }`,
    update(t, _u, post) {
      const peak = Math.sin(Math.PI * clamp((t - 0.3) / 0.4)) ** 2;
      post.flash = Math.max(post.flash, 0.1 * peak);
      post.bloomStrength += 0.1 * peak;
      const g = Math.sin(Math.PI * clamp((t - 0.1) / 0.9));
      post.gain = [post.gain[0] * (1 + 0.08 * g), post.gain[1] * (1 - 0.02 * g), post.gain[2] * (1 - 0.18 * g)];
    },
    weight: t => ss(0.36, 0.8, t),
    dom: t => [1 - ss(0, 0.16, t), ss(0.84, 1, t)],
    // B's DOM (the descending desk screen) only shows through the opening
    clipB(t, aspect) {
      if (t < 0.34) return 'circle(0px at 50% 50%)';
      const rad = aperture(t, aspect);
      return rad >= Math.hypot(aspect, 1) * 0.5 + 0.1 ? null : `circle(${(rad * 100).toFixed(3)}vh at 50% 50%)`;
    },
  };
}
