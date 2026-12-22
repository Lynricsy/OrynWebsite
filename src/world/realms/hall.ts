import type { Post, Shot } from '../engine';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 两端速度、加速度都为零；在区间外恰好是 0 或 1，停稳段的朝向才能严格为零 */
const ease = (a: number, b: number, p: number) => { const x = clamp((p - a) / (b - a)); return x * x * x * (x * (6 * x - 15) + 10); };

/**
 * 殿堂。0→0.3 从入口滑进来；0.3→0.55 停在中轴；0.55→0.8 横移，中途探进右列的柱间，让一根巨柱两次扫过光缝；0.8→1 停在右列柱前。
 * 巨柱占 |x| 24..38、z = 26k ± 5：x 超过 23 的一段必须落在 z -109..-125 的柱间里，否则会穿进石头。
 */
export function shot(p: number, aspect: number): Shot {
  const tall = aspect < 1;
  const glide = 1 - (1 - clamp(p / 0.34)) ** 3;       // 带着速度进来，减速停住
  const settle = ease(0, 0.3, p);
  const s = ease(0.55, 0.8, p);
  const z = mix(10, -95, glide) - 3 * (1 - (1 - clamp(p / 0.55)) ** 2) - 67 * s - 40 * clamp(p - 0.8) ** 2;
  /** 0→1→0 的平滑鼓包，两端恰好为 0 */
  const bump = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a)); return 16 * u * u * (1 - u) * (1 - u); };
  const x = 20.8 * ease(98, 120, -z) + (tall ? 3.2 : 5.5) * bump(107, 127, -z);
  const turn = bump(0.55, 0.8, p);
  const calm = settle * (1 - turn);
  return {
    realm: 'hall',
    lens: {
      pos: [x, mix(mix(1.1, 2.4, settle), 2, s), z],
      pitch: mix(0.24, 0, settle) + 0.07 * turn,
      yaw: (tall ? 0.3 : 0.42) * turn,
      roll: 0.03 * turn,
      focal: tall ? mix(0.58, 0.68, settle) : mix(0.82, 1.05, settle),
      shift: [tall ? 0 : -0.12 * s, mix(-0.1, -0.12, settle)],
    },
    values: {
      beam: [mix(3.2, 2.4, settle) + 1.4 * s, 2.2, 0.8, 1.6 * (1 - settle)],
      slit: [mix(1.5, 0.8, calm), mix(16, 0.35, calm), mix(1, 0.3, calm), -520],
      lamp: 1, calm, orb: [-17, 1.9, -128, 1],
      panelC: [0, 4, -120], panelH: [6, 3.6, 0.15], panelGlow: [0.62, 0.8, 1, 0],
    },
  };
}
export const post = (p: number): Partial<Post> => ({ bloom: mix(0.24, 0.17, ease(0, 0.3, p)), exposure: mix(1.15, 1, ease(0, 0.2, p)), vignette: 0.3 });
