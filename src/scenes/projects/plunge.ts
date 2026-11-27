import type { PerspectiveCamera } from 'three';
import { clamp, DEG, monotone, ss } from '../../engine/math';
import type { TransitionDef } from '../../engine/transitions';

/**
 * T5 · t-plunge（全站最大转场）：takeover → projects。
 *  0.00–0.18  A：沿光柱升向圆孔，金光过曝（白场下 A→B）
 *  0.16–0.38  B：从碑顶圆孔升出，金退成午后蓝，向后拉远到顶点：碑与倒影连成一条竖线「|」
 *  0.38–0.50  顶点停住，过渡句「每一面镜子，都存着一份。」
 *  0.50–0.64  俯冲，贴着水面掠向镜面
 *  0.64–0.70  触水：半入水的镜头，水线自下而上横切画面，涟漪外扩
 *  0.70–1.00  水下翻身：先翻过垂直，再滚转 180°，倒影世界被扶正 → projects 的第一帧
 * 相机路径与水线是 t 的纯函数，B（projects）和转场着色器共用这里的定义。
 */
export const SWITCH = 0.18;
export const CAPTION: readonly [number, number] = [0.37, 0.5];
const CROSS_A = 0.64, CROSS_B = 0.7;
/** Where the camera breaks the surface. */
export const IMPACT_Z = 199.5;
/** projects' first pose (must equal the end of the plunge). */
export const LANDING = { x: 0, y: -16, z: 188, pitch: 20 * DEG, yaw: Math.PI } as const;

const posY = monotone([[0.16, 66], [0.27, 112], [0.38, 30], [0.48, 28.5], [0.58, 6], [CROSS_A, 0.4], [CROSS_B, -0.4], [0.9, -13], [1, LANDING.y]]);
const posZ = monotone([[0.16, 0], [0.27, 30], [0.38, 340], [0.48, 330], [CROSS_A, 205], [CROSS_B, IMPACT_Z - 3], [0.9, 190], [1, LANDING.z]]);
// up the column into the sky, then look back down at the oculus burning in the slab's top, then out to the apex
const pitchDeg = monotone([[0.16, 80], [0.21, 24], [0.27, -56], [0.32, -30], [0.38, -5.04], [0.48, -5.6], [0.56, -15], [CROSS_A, -8], [CROSS_B, -9], [0.9, -200], [1, -200]]);

/** Pose the camera for transition progress t (B side, t ≥ SWITCH-ish). */
export function plungeCamera(t: number, cam: PerspectiveCamera): void {
  cam.position.set(0, posY(t), posZ(t));
  const roll = Math.PI * ss(0.8, 0.98, t);
  cam.rotation.set(pitchDeg(t) * DEG, 0, roll, 'YXZ');
  cam.updateMatrixWorld();
}

/** Half-submerged lens: waterline height (0 = frame bottom, 1 = top) or null when not crossing. */
export function waterline(t: number): number | null {
  return t > CROSS_A && t < CROSS_B ? ss(CROSS_A, CROSS_B, t) : null;
}

/** Impact rings on the surface: radius (m) and amplitude. */
export function ripple(t: number): [number, number] {
  const k = clamp((t - CROSS_A + 0.02) / (1 - CROSS_A));
  return [k * 70, t < CROSS_A - 0.02 ? 0 : 1.3 * (1 - k) ** 1.5];
}

export function tPlunge(): TransitionDef {
  return {
    kind: 'plunge',
    uniforms: { uSwitch: { value: SWITCH }, uLine: { value: -1 }, uLineA: { value: 0 } },
    glsl: /* glsl */`
      uniform float uSwitch, uLine, uLineA;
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
        return col;
      }`,
    update(t, u, post) {
      const line = waterline(t);
      u['uLine']!.value = line ?? -1;
      u['uLineA']!.value = line === null ? 0 : Math.sin(Math.PI * line) ** 0.5;
      const f = ss(SWITCH - 0.07, SWITCH, t) * (1 - ss(SWITCH, SWITCH + 0.07, t));
      post.flash = Math.max(post.flash, f);
      // a short white splash at the impact
      post.flash = Math.max(post.flash, 0.35 * Math.exp(-(((t - CROSS_A) / 0.012) ** 2)));
    },
    weight: t => (t < SWITCH ? 0 : 1),
    dom: t => [1 - ss(0, 0.05, t), ss(0.3, 0.36, t)],
  };
}
