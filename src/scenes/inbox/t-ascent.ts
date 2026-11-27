import type { TransitionDef } from '../../engine/transitions';
import { ss } from '../../engine/math';

/**
 * T9 · t-ascent (inbox → clients): vertical lift-off. Both sides keep flying (A rises off the brine,
 * B climbs from the night side to orbit); between them the edge of the sky sweeps down the frame as a
 * curved limb — first the green airglow layer we pass through, then the atmosphere pulled into one thin
 * blue line. Above the limb is space (B), below it the receding lake (A). The curve tightens as we climb.
 */
export function tAscent(): TransitionDef {
  return {
    kind: 'g5:ascent',
    glsl: /* glsl */`
      vec3 transition(vec2 uv){
        float e = smoothstep(0.22, 0.82, uT);
        float R = mix(7.0, 1.25, smoothstep(0.2, 0.9, uT));       // limb radius (uv-height units)
        float yf = mix(1.18, -0.42, e);                            // where the limb crosses the centre line
        vec2 c = vec2(0.5 * uAspect, yf - R);
        vec2 p = vec2(uv.x * uAspect, uv.y);
        float d = length(p - c) - R;                               // > 0 above the limb
        // below the limb: the lake, hazing and lifting as the air thins
        vec2 ua = uv + vec2(0.0, 0.05 * e);
        vec3 a = getA(clamp(ua, 0.0, 1.0));
        float under = smoothstep(0.0, -0.12, d);
        a = mix(a, a * vec3(0.7, 0.85, 1.0) + vec3(0.006, 0.014, 0.03) * (1.0 - under), 0.6 * e);
        vec3 b = getB(uv);
        float k = smoothstep(-0.004, 0.004, d);
        vec3 col = mix(a, b, k);
        float live = sin(3.14159 * clamp((uT - 0.18) / 0.72, 0.0, 1.0));
        // airglow sheet (wide, green) just under the limb, atmosphere line (thin, blue) on it
        col += vec3(0.05, 0.22, 0.12) * exp(-abs(d + 0.03) / 0.05) * live * 0.9;
        col += vec3(0.35, 0.75, 1.6) * (exp(-abs(d) / 0.0035) * 1.6 + exp(-abs(d) / 0.02) * 0.35) * live;
        return col;
      }`,
    weight: t => ss(0.35, 0.75, t),
    dom: t => [1 - ss(0, 0.2, t), ss(0.84, 1, t)],
  };
}
