import type { TransitionDef } from '../../engine/transitions';
import { ss } from '../../engine/math';

/**
 * T8 t-dust · 尘化星. A (security, exit = t) already does the physics: the wind stops, the dust freezes,
 * the camera tilts up while every grain recedes into a star and the crust turns to a brine mirror.
 * The composite lets the night lake (B) rise from the bottom of the frame like brine spreading, while A's
 * stars stay lit until B's own sky has settled — the particle count never visibly drops.
 */
export function dust(): TransitionDef {
  return {
    kind: 'g4:dust',
    glsl: /* glsl */`
      float hd(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hd(i), hd(i + vec2(1, 0)), f.x), mix(hd(i + vec2(0, 1)), hd(i + vec2(1, 1)), f.x), f.y); }
      vec3 transition(vec2 uv){
        vec3 a = getA(uv), b = getB(uv);
        float k = smoothstep(0.25, 0.95, uT);
        float n = vn(vec2(uv.x * 7.0, uv.y * 2.0 + uT)) * 0.5 + vn(uv * 23.0) * 0.25;
        float front = k * 1.45 - uv.y - n * 0.18;
        float m = smoothstep(0.0, 0.12, front);
        vec3 col = mix(a, b, m);
        /* A's stars outlive the reveal */
        float la = max(a.r, max(a.g, a.b));
        col += a * smoothstep(0.55, 1.6, la) * m * (1.0 - smoothstep(0.75, 1.0, uT));
        /* a thin brine line where the reveal front crosses */
        col += vec3(0.5, 0.7, 0.75) * exp(-abs(front) / 0.003) * (1.0 - k) * 0.12;
        return col;
      }`,
    weight: t => ss(0.35, 0.85, t),
    dom: t => [1 - ss(0, 0.2, t), ss(0.75, 1, t)],
  };
}
