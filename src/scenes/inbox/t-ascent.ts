import type { TransitionDef } from '../../engine/transitions';
import { ss } from '../../engine/math';

/**
 * T9 · t-ascent (inbox → clients): vertical lift-off. Both sides keep flying (A rises off the brine,
 * B climbs from the night side to orbit). There is only ever one line: the lake's own horizon. It starts
 * straight where A's camera sees it, lights up (green airglow under a thin blue atmosphere line) and bends
 * in place into the Earth's limb as we climb, then sweeps down the frame. Above it A's sky dissolves into
 * B's space; below it the receding lake (A) hazes.
 */
export function tAscent(): TransitionDef {
  return {
    kind: 'g5:ascent',
    glsl: /* glsl */`
      vec3 transition(vec2 uv){
        // A's horizon, from the same pitch / fov ramps as ascentCamera (night-path.ts)
        float pitch = radians(mix(25.0, -16.0, smoothstep(0.0, 0.5, uT)));
        float fov = radians(mix(54.0, 62.0, smoothstep(0.1, 1.0, uT)));
        float hy = 0.5 - 0.5 * tan(pitch) / tan(0.5 * fov);
        float yf = hy;                                             // the limb is A's own horizon, rising as we pitch down
        float R = 1.0 / mix(1.0 / 80.0, 1.0 / 1.25, smoothstep(0.05, 0.6, uT)); // straight → curved
        vec2 c = vec2(0.5 * uAspect, yf - R);
        vec2 p = vec2(uv.x * uAspect, uv.y);
        float d = length(p - c) - R;                               // > 0 above the limb
        // below the limb: the lake, hazing as the air thins. A itself is bent with the arc (sampled so its
        // straight horizon lands on the curve), so the lake line becomes the limb instead of a second line
        float arcY = c.y + sqrt(max(R * R - (p.x - c.x) * (p.x - c.x), 0.0));
        // below the curve A is shifted so its horizon sits on it; above, A's sky [arcY, 1] is mapped linearly
        // onto [yf, 1] -- continuous, monotonic, only ever compressing, and never sampling past the top edge
        // (clamped samples there smeared single stars into thin vertical streaks)
        float ya = uv.y < arcY
          ? uv.y + (yf - arcY)
          : yf + (uv.y - arcY) * (1.0 - yf) / max(1.0 - arcY, 1e-3);
        vec3 a = getA(vec2(uv.x, clamp(ya, 0.0, 1.0)));
        float under = smoothstep(0.0, -0.12, d);
        float haze = smoothstep(0.2, 0.75, uT);
        a = mix(a, a * vec3(0.7, 0.85, 1.0) + vec3(0.006, 0.014, 0.03) * (1.0 - under), 0.6 * haze);
        vec3 b = getB(uv);
        // above it, A's sky gives way to B's space only once the line has risen past B's own horizon
        float k = smoothstep(-0.004, 0.004, d) * smoothstep(0.3, 0.5, uT);
        vec3 col = mix(a, b, k);
        // then the whole frame settles into B (its own limb takes over; no second line sweeps across)
        col = mix(col, b, smoothstep(0.46, 0.72, uT));
        float live = sin(3.14159 * clamp(uT / 0.85, 0.0, 1.0)) * (1.0 - smoothstep(0.44, 0.58, uT));
        // airglow sheet (wide, green) just under the limb, atmosphere line (thin, blue) on it
        col += vec3(0.05, 0.22, 0.12) * exp(-abs(d + 0.03) / 0.05) * live * 0.9;
        col += vec3(0.35, 0.75, 1.6) * (exp(-abs(d) / 0.0035) * 1.6 + exp(-abs(d) / 0.02) * 0.35) * live;
        return col;
      }`,
    weight: t => ss(0.35, 0.75, t),
    dom: t => [1 - ss(0, 0.15, t), ss(0.78, 0.96, t)],
  };
}
