import type { TransitionDef } from '../../engine/transitions';
import { ss } from '../../engine/math';

/**
 * T10 · t-syzygy (clients → finale): Sun, Moon and Earth line up. A (clients exit) slides onto the umbra
 * axis — the Moon swallows the Sun — then turns and falls down the axis toward the centre of the shadow,
 * where the seam of the slab shows as a lit stroke: ◐|. Inside the shadow the ground opens (B: finale
 * enter, falling onto the flat in totality), the disc widens to the frame, and B's diamond ring flashes.
 */
export function tSyzygy(): TransitionDef {
  return {
    kind: 'g5:syzygy',
    glsl: /* glsl */`
      vec3 transition(vec2 uv){
        vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
        float e = pow(smoothstep(0.46, 0.84, uT), 1.7);
        float R = e * (length(vec2(uAspect, 1.0)) * 0.5 + 0.06);
        float d = length(p) - R;
        float k = 1.0 - smoothstep(-0.003, 0.003, d);
        // the shadow's edge bends the light a little (penumbral rim, coppery)
        vec2 ua = uv + normalize(p + 1e-5) / vec2(uAspect, 1.0) * exp(-max(d, 0.0) / 0.04) * 0.012 * (1.0 - e);
        vec3 col = mix(getA(ua), getB(uv), k);
        float rim = sin(3.14159 * clamp((uT - 0.46) / 0.4, 0.0, 1.0));
        col += vec3(1.1, 0.55, 0.25) * (exp(-abs(d) / 0.006) * 0.6 + exp(-abs(d) / 0.05) * 0.12) * rim;
        // the seam: a lit stroke at the heart of the umbra (|), hands over to B's own seam
        float s = smoothstep(0.48, 0.54, uT) * (1.0 - smoothstep(0.62, 0.72, uT));
        float hgt = mix(0.01, 0.06, smoothstep(0.48, 0.66, uT));
        float seam = exp(-abs(p.x) / 0.0012) * (1.0 - smoothstep(hgt * 0.7, hgt, abs(p.y)));
        col += vec3(1.4, 2.4, 2.6) * seam * s * 1.4 + vec3(0.2, 0.35, 0.4) * exp(-length(p / vec2(0.01, hgt)) * 2.0) * s;
        return col;
      }`,
    weight: t => ss(0.5, 0.82, t),
    dom: t => [1 - ss(0, 0.18, t), ss(0.96, 1, t)],
  };
}
