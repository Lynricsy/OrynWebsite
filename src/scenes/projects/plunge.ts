import type { PerspectiveCamera } from 'three';
import { clamp, DEG, monotone, ss } from '../../engine/math';
import type { TransitionDef } from '../../engine/transitions';

/**
 * T5 · t-plunge（全站最大转场）：takeover → projects。
 *  0.00–0.18  A：沿光柱升向圆孔，金光过曝（白场下 A→B）
 *  0.16–0.38  B：从碑顶圆孔升出，金退成午后蓝，向后拉远到顶点：碑与倒影连成一条竖线「|」
 *  0.38–0.50  顶点停住，过渡句「每一面镜子，都存着一份。」
 *  0.50–0.64  俯冲，贴着水面掠向镜面
 *  0.64–0.70  触水：半入水的镜头，水线自下而上横切画面，水花白闪，镜头上挂水、气泡上冲
 *  0.70–0.78  水下停一拍：涟漪沿水面下侧外扩，扫过倒立碑的碑脚（碑脚亮一圈）
 *  0.78–1.00  翻身：先翻过垂直，再滚转 180°，倒影世界被扶正 → projects 的第一帧
 * 相机路径与水线是 t 的纯函数，B（projects）和转场着色器共用这里的定义。
 */
export const SWITCH = 0.18;
export const CAPTION: readonly [number, number] = [0.37, 0.5];
const CROSS_A = 0.64, CROSS_B = 0.7, HOLD = 0.78;
/** Where the camera breaks the surface. */
export const IMPACT_Z = 199.5;
/** projects' first pose (must equal the end of the plunge). */
export const LANDING = { x: 0, y: -16, z: 188, pitch: 20 * DEG, yaw: Math.PI } as const;

const posY = monotone([[0.16, 66], [0.27, 112], [0.38, 30], [0.48, 28.5], [0.58, 6], [CROSS_A, 0.4], [CROSS_B, -0.4], [HOLD, -2.6], [0.92, -13], [1, LANDING.y]]);
const posZ = monotone([[0.16, 0], [0.27, 30], [0.38, 340], [0.48, 330], [CROSS_A, 205], [CROSS_B, IMPACT_Z - 3], [HOLD, IMPACT_Z - 5], [0.92, 190], [1, LANDING.z]]);
// up the column into the sky, then look back down at the oculus burning in the slab's top, then out to the apex
const pitchDeg = monotone([[0.16, 80], [0.21, 24], [0.27, -56], [0.32, -30], [0.38, -5.04], [0.48, -5.6], [0.56, -15], [CROSS_A, -8], [CROSS_B, -9], [HOLD, -11], [0.94, -200], [1, -200]]);

/** Pose the camera for transition progress t (B side, t ≥ SWITCH-ish). */
export function plungeCamera(t: number, cam: PerspectiveCamera): void {
  cam.position.set(0, posY(t), posZ(t));
  const roll = Math.PI * ss(0.84, 0.98, t);
  cam.rotation.set(pitchDeg(t) * DEG, 0, roll, 'YXZ');
  cam.updateMatrixWorld();
}

/** Half-submerged lens: waterline height (0 = frame bottom, 1 = top) or null when not crossing. */
export function waterline(t: number): number | null {
  return t > CROSS_A && t < CROSS_B ? ss(CROSS_A, CROSS_B, t) : null;
}

/** Impact rings on the surface: radius (m) and amplitude. Fast enough to sweep the nearby feet during the hold. */
export function ripple(t: number): [number, number] {
  const k = clamp((t - CROSS_A + 0.02) / 0.38);
  return [k * 95, t < CROSS_A - 0.02 ? 0 : 1.3 * (1 - k) ** 1.5];
}

export function tPlunge(): TransitionDef {
  return {
    kind: 'plunge',
    uniforms: { uSwitch: { value: SWITCH }, uLine: { value: -1 }, uLineA: { value: 0 }, uWet: { value: 0 } },
    glsl: /* glsl */`
      uniform float uSwitch, uLine, uLineA, uWet;
      vec3 transition(vec2 uv){
        if (uT < uSwitch) return getA(uv);
        vec3 col = getB(uv);
        if (uLineA > 0.001) {
          float w = sin(uv.x * 37.0 + uTime * 2.3) * 0.004 + sin(uv.x * 11.0 - uTime * 1.4 + uv.y * 3.0) * 0.008;
          float d = uv.y - uLine - w;
          float near = exp(-abs(d) * 38.0);
          // the meniscus bends what is right next to it, the film under it smears the lens
          vec3 bent = getB(uv + vec2(w * 2.0, -0.03 * sign(d) * near));
          col = mix(col, bent, near * uLineA);
          if (d < 0.0) col = mix(col, getB(uv + vec2(w * 4.0, w * 3.0 + 0.004)), 0.55 * uLineA * exp(d * 6.0));
          col += vec3(1.25, 1.22, 1.15) * (exp(-abs(d) * 520.0) * 2.2 + near * 0.12) * uLineA;
        }
        if (uWet > 0.001) {
          // below the waterline: a film on the lens wobbles the picture, bubbles rush up past it
          float under = uLine < 0.0 ? 1.0 : smoothstep(0.02, -0.02, uv.y - uLine);
          vec2 wob = vec2(sin(uv.y * 23.0 + uTime * 3.1 + uv.x * 4.0), sin(uv.x * 17.0 - uTime * 2.4)) * 0.006;
          float lane = floor(uv.x * uAspect * 11.0);
          float sp = 0.7 + 0.6 * fract(sin(lane * 91.7) * 437.5);
          vec2 g = vec2(uv.x * uAspect, uv.y - (uT - ${CROSS_A.toFixed(2)}) * 4.5 * sp) * 11.0;
          vec2 id = floor(g), f = fract(g) - 0.5;
          float h = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
          float on = step(0.7, h);
          vec2 o = (vec2(fract(h * 7.13), fract(h * 3.31)) - 0.5) * 0.5;
          float r = 0.04 + 0.1 * fract(h * 11.7);
          vec2 q = f - o;
          float dd = length(q);
          float inB = on * smoothstep(r, r - 0.02, dd);
          vec2 lens = q * inB * 0.04 / uAspect;
          vec3 wetCol = getB(uv + (wob + lens) * uWet);
          // a thin rim, lit from above-left, never a full neon circle
          float lit = 0.25 + 0.75 * smoothstep(-0.2, 0.9, dot(q / max(dd, 1e-4), vec2(-0.5, 0.86)));
          wetCol += vec3(0.75, 1.0, 0.97) * on * (exp(-abs(dd - r) * 120.0) * 0.4 * lit + inB * 0.03);
          col = mix(col, wetCol, uWet * under);
        }
        return col;
      }`,
    update(t, u, post) {
      const line = waterline(t);
      u['uLine']!.value = line ?? -1;
      u['uLineA']!.value = line === null ? 0 : Math.sin(Math.PI * line) ** 0.5;
      // lens wetness after the impact: water film + bubbles rushing up past the lens
      u['uWet']!.value = ss(CROSS_A, CROSS_A + 0.02, t) * (1 - ss(CROSS_B + 0.01, HOLD + 0.02, t));
      const f = ss(SWITCH - 0.07, SWITCH, t) * (1 - ss(SWITCH, SWITCH + 0.07, t));
      post.flash = Math.max(post.flash, f);
      // a short white splash at the impact
      post.flash = Math.max(post.flash, 0.35 * Math.exp(-(((t - CROSS_A) / 0.012) ** 2)));
    },
    weight: t => (t < SWITCH ? 0 : 1),
    dom: t => [1 - ss(0, 0.05, t), ss(0.3, 0.36, t)],
  };
}
