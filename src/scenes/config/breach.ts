import type { TransitionDef } from '../../engine/transitions';
import { ss } from '../../engine/math';

/**
 * T7 t-breach · 晶柱破壳. A (config, exit = t) rides the growing pillar into the cavern roof while the crust
 * cracks white-hot above it; B (security, enter = t) comes up out of the hole among the same shards.
 * Here the crust shatters in screen space: Voronoi plates open outward from the breach point, each plate
 * carrying its piece of A away before it lets B through; the plate seams burn first. Pure in t.
 */
export function breach(): TransitionDef {
  return {
    kind: 'g4:breach',
    uniforms: { uC: { value: [0.5, 0.74] } },
    glsl: /* glsl */`
      uniform vec2 uC;
      vec2 h2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
      /* 2×2 Voronoi (jitter kept in the cell's middle half so the nearest site is always among the 4) */
      vec4 voro(vec2 x){
        vec2 n = floor(x), f = fract(x);
        vec2 o = step(0.5, f) - 1.0;
        float d1 = 8.0, d2 = 8.0; vec2 c1 = vec2(0.0);
        for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++){
          vec2 g = o + vec2(float(i), float(j));
          vec2 s = g + 0.25 + 0.5 * h2(n + g);
          float d = length(s - f);
          if (d < d1) { d2 = d1; d1 = d; c1 = n + s; } else if (d < d2) { d2 = d; }
        }
        return vec4(c1, d2 - d1, h2(floor(c1) + 3.7).x);
      }
      vec3 transition(vec2 uv){
        vec2 asp = vec2(uAspect, 1.0);
        vec2 p = (uv - uC) * asp;
        float r = length(p);
        /* plates: small near the breach, larger outward */
        float sc = mix(9.0, 4.5, smoothstep(0.0, 1.2, r));
        vec4 v = voro(p * sc + 11.0);
        vec2 cell = (v.xy - 11.0) / sc;
        float cr = length(cell);
        float open = 0.4 + 0.26 * smoothstep(0.0, 1.25, cr) + v.w * 0.05;
        float e = clamp((uT - open) / 0.1, 0.0, 1.0);
        /* the plate lifts and flies outward carrying A, then is gone */
        vec2 away = normalize(cell + 1e-4) * e * e * 0.18 + vec2(0.0, e * 0.06);
        vec3 a = getA(uv - away / asp) * (1.0 - 0.5 * e);
        vec3 b = getB(uv);
        float gone = smoothstep(0.35, 0.95, e);
        vec3 col = mix(a, b, gone);
        /* seams burn white-hot just before their plates go */
        float pre = smoothstep(open - 0.18, open, uT) * (1.0 - gone);
        float seam = exp(-v.z / 0.014) * pre;
        col += vec3(2.2, 1.8, 1.45) * seam + vec3(1.0, 0.7, 0.5) * exp(-v.z / 0.07) * pre * 0.2;
        /* light from beyond the crust pours through the first opening */
        col += vec3(1.2, 0.9, 0.7) * exp(-r * 6.0) * smoothstep(0.35, 0.5, uT) * (1.0 - smoothstep(0.5, 0.72, uT)) * 1.2;
        return col;
      }`,
    update(t, _u, post) {
      post.flash = Math.max(post.flash, ss(0.44, 0.54, t) * (1 - ss(0.54, 0.7, t)) * 0.3);
    },
    weight: t => ss(0.45, 0.75, t),
    dom: t => [1 - ss(0, 0.25, t), ss(0.8, 1, t)],
  };
}
