import { PerspectiveCamera, Vector3 } from 'three';
import type { TransitionDef } from '../../engine/transitions';
import { ss } from '../../engine/math';
import { ascentOrbitCamera } from '../clients/orbit-path';

/**
 * T9 · t-ascent (inbox → clients): vertical lift-off. Both sides keep flying (A rises off the brine,
 * B climbs from the night side to orbit). There is only ever one edge. It starts as the lake's own
 * horizon, straight where A's camera sees it, lights up (green airglow under a thin blue atmosphere line)
 * and bends as we climb; by mid-way it has become the real limb of B's planet (B's camera is replayed here
 * to find it), so the glow sits on the one planet outline. Outside the edge A's sky gives way to B's space;
 * inside, the starry lake gives way to B's planet disc.
 */
export function tAscent(): TransitionDef {
  const cam = new PerspectiveCamera(50, 16 / 9, 0.0003, 400);
  const bx = new Vector3(), by = new Vector3(), bz = new Vector3();
  return {
    kind: 'g5:ascent',
    uniforms: {
      uBP: { value: new Vector3() }, uBX: { value: bx }, uBY: { value: by }, uBZ: { value: bz }, uBTan: { value: 1 },
    },
    update(t, u, _post, frame) {
      cam.aspect = frame.viewport.width / frame.viewport.height;
      ascentOrbitCamera(cam, t);
      cam.updateMatrixWorld();
      cam.matrixWorld.extractBasis(bx, by, bz);
      (u['uBP']!.value as Vector3).copy(cam.position);
      u['uBTan']!.value = Math.tan((cam.fov * Math.PI) / 360);
    },
    glsl: /* glsl */`
      uniform vec3 uBP, uBX, uBY, uBZ; uniform float uBTan;
      vec3 transition(vec2 uv){
        // A's horizon, from the same pitch / fov ramps as ascentCamera (night-path.ts)
        float pitch = radians(mix(25.0, -16.0, smoothstep(0.0, 0.5, uT)));
        float fov = radians(mix(54.0, 62.0, smoothstep(0.1, 1.0, uT)));
        float hy = 0.5 - 0.5 * tan(pitch) / tan(0.5 * fov);
        float yf = hy;                                             // A's horizon, rising as we pitch down
        // mild curvature only: the strong curve comes from B's real limb once the edge hands over to it
        float R = 1.0 / mix(1.0 / 80.0, 1.0 / 4.0, smoothstep(0.05, 0.3, uT));
        vec2 c = vec2(0.5 * uAspect, yf - R);
        vec2 p = vec2(uv.x * uAspect, uv.y);
        float dA = length(p - c) - R;                              // > 0 above A's bent horizon
        // B's planet limb: angular distance of this pixel's ray from the tangent cone (unit-radius planet)
        vec2 ndc = uv * 2.0 - 1.0;
        vec3 dir = normalize(-uBZ + uBX * ndc.x * uBTan * uAspect + uBY * ndc.y * uBTan);
        float L = length(uBP);
        float th = acos(clamp(dot(dir, -uBP / L), -1.0, 1.0));
        float dB = (th - asin(min(1.0 / L, 1.0))) / (2.0 * atan(uBTan));   // in frame heights, > 0 = space
        // the one edge: A's horizon hands over to B's limb where the two nearly coincide (A pitching down,
        // B still near the ground), before any of B is on screen
        float d = mix(dA, dB, smoothstep(0.2, 0.34, uT));
        // A is bent onto that edge: per column, [0, edge] maps onto [0, hy] and [edge, 1] onto [hy, 1], so A's
        // horizon always sits on the edge -- monotonic, never sampling outside A (clamped samples smeared
        // single stars into vertical streaks)
        float eY = uv.y - d;                                        // edge height in this column (≈)
        float ya = d < 0.0 ? uv.y * hy / max(eY, 1e-3) : hy + d * (1.0 - hy) / max(1.0 - eY, 1e-3);
        vec3 a = getA(vec2(uv.x, clamp(ya, 0.0, 1.0)));
        float under = smoothstep(0.0, -0.12, d);
        float haze = smoothstep(0.2, 0.75, uT);
        a = mix(a, a * vec3(0.7, 0.85, 1.0) + vec3(0.006, 0.014, 0.03) * (1.0 - under), 0.6 * haze);
        float inside = 1.0 - smoothstep(-0.004, 0.004, d);
        // as the disc forms, the starry lake inside it goes dark (no stars inside the planet) ...
        a = mix(a, vec3(0.006, 0.012, 0.016), inside * smoothstep(0.3, 0.44, uT));
        vec3 b = getB(uv);
        // ... and B's planet fills it; outside the edge A's sky gives way to B's space
        vec3 col = mix(a, b, mix(smoothstep(0.32, 0.5, uT), smoothstep(0.42, 0.58, uT), inside));
        float live = sin(3.14159 * clamp(uT / 0.9, 0.0, 1.0)) * (1.0 - smoothstep(0.62, 0.82, uT));
        // airglow sheet (wide, green) just under the limb, atmosphere line (thin, blue) on it
        col += vec3(0.05, 0.22, 0.12) * exp(-abs(d + 0.03) / 0.05) * live * 0.9;
        col += vec3(0.35, 0.75, 1.6) * (exp(-abs(d) / 0.0035) * 1.6 + exp(-abs(d) / 0.02) * 0.35) * live;
        return col;
      }`,
    weight: t => ss(0.35, 0.75, t),
    dom: t => [1 - ss(0, 0.15, t), ss(0.78, 0.96, t)],
  };
}
