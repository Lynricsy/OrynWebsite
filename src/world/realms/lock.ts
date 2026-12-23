import type { Lens, Post, Shot } from '../engine';
import { rayAt } from '../lens';
import type { View } from '../state';

/** 环组外径、环宽、每级下沉、最外一环所在的 z（米）。着色器从 uGeo 读同一份 */
export const GEO = [8.7, 1.17, 0.42, -1] as const;
export const RINGS = 6;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (a: number, b: number, p: number) => { const x = clamp((p - a) / (b - a)); return x * x * x * (x * (6 * x - 15) + 10); };

/**
 * 停留时镜头正对门，靠移轴把门心放到画面指定处，所以圆一直是正圆，环好认也好抓。
 * 0→0.3 从铜环近处退开，露出整扇门；0.3→0.66 正文停留，极慢地推近；0.7→1 朝门心推进。
 */
export function shot(p: number, aspect: number): Shot {
  const tall = aspect < 1;
  const back = 1 - (1 - clamp(p / 0.31)) ** 3, dwell = clamp((p - 0.2) / 0.5), leave = ease(0.62, 1.05, p);
  const x = mix(mix(-6, -2.6, back) + 1.8 * dwell, 0, leave), y = mix(mix(-1.5, -5.6, back) + 0.8 * dwell, -1.2, leave);
  const z = mix(mix(11, 34, back) - 2.4 * dwell, 13, leave);
  const focal = tall ? 1.72 * aspect : Math.min(1.4, 0.92 * aspect);
  // 门心在画面里的位置（屏高单位，原点在画面中央）
  const cx = tall ? 0 : mix(Math.min(0.5 * aspect - 0.4, 0.5), 0.06, leave), cy = mix(tall ? 0.02 : -0.005, 0, leave);
  return {
    realm: 'lock',
    lens: {
      pos: [x, y, z], yaw: 0.34 * (1 - back) ** 2, roll: -0.05 * (1 - back) ** 2, focal,
      shift: [cx + (x * focal) / z, cy + (y * focal) / z],
    },
    values: { geo: GEO },
  };
}
export const post = (p: number): Partial<Post> => ({ bloom: 0.2, exposure: mix(1.25, 1.1, ease(0, 0.3, p)), vignette: 0.34 });

/** 屏幕上一点投到第 ring 道环的平面上；angle 是从十二点起顺时针的弧度 */
export function onRing(l: Lens, v: View, x: number, y: number, ring: number): { r: number; angle: number } {
  const { from, dir } = rayAt(l, v, x, y), t = (GEO[3] - GEO[2] * ring - from[2]) / dir[2];
  const px = from[0] + dir[0] * t, py = from[1] + dir[1] * t;
  return { r: Math.hypot(px, py), angle: Math.atan2(px, py) };
}
/** 屏幕上一点落在哪道环上，不在环上时返回 null。与着色器里的 leaf 走同一套台阶 */
export function ringAt(l: Lens, v: View, x: number, y: number): number | null {
  for (let j = 0; j <= RINGS; j++) {
    const { r } = onRing(l, v, x, y, j), outer = GEO[0] - GEO[1] * j;
    if (r > outer) return j ? j - 1 : null;
    if (j < RINGS && r >= outer - GEO[1]) return j;
  }
  return null;
}
