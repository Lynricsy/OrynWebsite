/**
 * 碑林：几何、镜头与碑面排版。单位是米，碑面都朝 +z；三块碑斜着排进深处，镜头沿这条斜线走，
 * 走过的碑从画面左侧出去，没看的在右边等着，所以它们永远不会站到标题后面。
 */
import type { Lens, Post, Shot, Values } from '../engine';
import type { Vec3 } from '../state';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ramp = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const COUNT = 3;
export const ROWS = 7;
const HALF = 5, TOP = 13.2, STEP: readonly [number, number] = [20, -14];
export const foot = (k: number): readonly [number, number] => [STEP[0] * k, STEP[1] * k];

/** 碑面排版（米）：第一行顶端的高度、行高、加减号与代码的左端、每个字符的宽度。竖屏的行更高，手指点得准 */
export interface Sheet { top: number; row: number; sign: number; left: number; char: number; tab: number }
export const sheet = (aspect: number): Sheet => aspect < 1
  ? { top: 11.8, row: 0.98, sign: -4.84, left: -4.5, char: 0.2215, tab: 2 }
  : { top: 11.3, row: 0.76, sign: -4.5, left: -4.06, char: 0.1955, tab: 4 };
/** 贴字的那一块碑面：从碑顶到最后一行之下，四角从左上起顺时针 */
export const HEIGHT = (s: Sheet): number => TOP - s.top + ROWS * s.row;
export const corners = (k: number, s: Sheet): Vec3[] => {
  const [x, z] = foot(k), low = TOP - HEIGHT(s);
  return [[x - HALF, TOP, z], [x + HALF, TOP, z], [x + HALF, low, z], [x - HALF, low, z]];
};
export const WIDTH = HALF * 2;

/** 视线落在哪块碑的正面上 */
export function touch(o: Vec3, d: Vec3): { k: number; x: number; y: number } | null {
  for (let k = 0; k < COUNT; k++) {
    const [x, z] = foot(k), t = (z - o[2]) / d[2], u = o[0] + d[0] * t - x, y = o[1] + d[1] * t;
    if (t > 0 && Math.abs(u) < HALF && y > 0 && y < TOP) return { k, x: u, y };
  }
  return null;
}

/** 交互状态，由 ui/review.ts 写入 */
export interface Hall {
  /** 镜头停在第几块碑前（可以在两块之间）；wide 为 1 时退后，三块同框 */
  at: number; wide: number;
  lit: readonly number[]; blaze: number;
  rows: Float32Array;
  lamp: Vec3; cord: [number, number];
  grind: [number, number, number, number];
}

export function shot(p: number, aspect: number, s: Hall): Shot {
  const tall = aspect < 1, near = ramp(p, 0, 0.27), away = ramp(p, 0.74, 1), wide = s.wide, [x, z] = foot(s.at);
  let lens: Lens;
  if (tall) {
    // 碑宽几乎占满屏宽；碑顶落在标题之下
    const w = Math.min(0.96 * aspect, 0.56), f = 1.2, d = (WIDTH * f) / w, crown = 0.2 + (aspect - 0.462) * 0.27;
    const back = mix(d, 34, wide) + 9 * (1 - near) + 8 * away, k = f / d;
    lens = {
      pos: [mix(x - 1.2, -12, wide), mix(2.4, 3.4, wide) + 3 * away, mix(z, 0, wide) + back],
      yaw: mix(-0.05, -0.47, wide), pitch: 0, focal: mix(f, 0.76, wide),
      shift: [mix(0.005, 0, wide), mix(crown - (TOP - 2.4) * k, -0.09, wide)],
    };
  } else {
    const squat = Math.min(1, aspect / 1.6);
    lens = {
      pos: [mix(x - 8.5, -14, wide) - 3 * (1 - near), mix(2.4, 3.2, wide) + 2.6 * away, mix(z + 20.5, 42, wide) + 7 * (1 - near) + 7 * away],
      yaw: mix(-0.16, -0.33, wide) - 0.03 * (1 - near), focal: mix(1.3, 1.54, wide),
      shift: [mix(mix(-0.13, -0.05, squat), 0.145, wide), mix(-0.29, -0.27, wide)],
    };
  }
  const values: Values = {
    text: [sheet(aspect).top, sheet(aspect).row, ROWS],
    stone: new Float32Array(Array.from({ length: COUNT }, (_, k) => {
      const f = Math.max(0, 1 - Math.abs(k - s.at));
      return [...foot(k), mix(mix(0.16, 0.56, f), 0.5, wide), s.lit[k]!];
    }).flat()),
    row: s.rows, blaze: s.blaze, grind: s.grind,
    lamp: [...s.lamp, 4.2 * ramp(p, 0.04, 0.26)], cord: s.cord,
    man: tall ? TALL : FLAT,
  };
  return { realm: 'stele', lens, values };
}
/** 每块碑前的人：第一块前仰头看的，第二块架子上还在凿的，第三块前又一个看的 */
const people = (rows: [number, number, number, number][]) => new Float32Array(rows.flatMap(([u, y, z, pose], k) => [foot(k)[0] + u, y, foot(k)[1] + z, pose]));
const FLAT = people([[1.6, 0, 0.8, 0], [2.7, 2.1, 0.75, 1], [-2.4, 0, 0.8, 0]]);
const TALL = people([[3, 3.3, 0.75, 1], [-2.6, 0, 0.8, 0], [2.6, 3.3, 0.75, 1]]);

export const post = (_p: number): Partial<Post> => ({ bloom: 0.07, vignette: 0.3, exposure: 1, grain: 0.012 });
