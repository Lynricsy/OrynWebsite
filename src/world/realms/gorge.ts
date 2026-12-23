import type { Lens, Post, Shot } from '../engine';
import { rayAt } from '../lens';
import type { Vec3, View } from '../state';

/** 船位个数；着色器里的 uBoat 与 uLamp 同长 */
export const BERTHS = 6;
/** 握戟的手离河心多远、右戟所在的 z（左戟在它前面 5 米）。与 gorge.frag 里的 GRIP、PLANE 相同 */
const GRIP = 30, PLANE = 18, STAND = 64;

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const ease = (a: number, b: number, p: number): number => { const x = clamp((p - a) / (b - a)); return x * x * x * (x * (6 * x - 15) + 10); };

/** lift 0 = 戟头砸进河心，0.8 = 平时高高交叉，1 = 完全让开 */
export const angleOf = (lift: number): number => (-54 + 121 * lift) * Math.PI / 180;
const handOf = (lift: number): number => 56 + 16 * lift;

export interface Pose { lift: number; drip: number; bow: number; eye: number; scan: Vec3; splash: number; force: number; glory: number; boat: Float32Array; lamp: Float32Array; jolt: number; /** 等你点头时镜头凑近多少 */ near: number }

/** 肘在肩与手之间，往外、往前撑开；两段臂长不变 */
function elbow(lift: number): [number, number, number, number] {
  const a = [-15, 95, 3] as const, b = [GRIP - STAND, handOf(lift), PLANE + 2.5] as const;
  const d = b.map((x, i) => x - a[i]!), l = Math.hypot(...d), bend = Math.sqrt(Math.max(0, 23.5 * 23.5 - l * l / 4));
  // 撑开的方向：前方去掉沿手臂的分量
  const out = [-0.5, -0.5, 0.7], k = out.reduce((s, x, i) => s + x * d[i]!, 0) / (l * l), side = out.map((x, i) => x - k * d[i]!), n = Math.hypot(...side);
  return [0, 1, 2].map(i => (a[i]! + b[i]!) / 2 + side[i]! / n * bend).concat(0) as [number, number, number, number];
}

/**
 * 0→0.3 从高处的雾里降到水面上；0.26→0.71 正文停留，极慢地漂近；0.72→1 从戟下穿出去。
 * 镜头始终水平，靠移轴定构图：石像的竖线不会歪。
 */
export function shot(p: number, aspect: number, s: Pose): Shot {
  const tall = aspect < 1;
  const down = 1 - (1 - clamp(p / 0.3)) ** 3, dwell = clamp((p - 0.24) / 0.5), leave = ease(0.7, 1.05, p);
  const z = mix(mix(255, 196, down) - 9 * dwell - 15 * s.near, 34, leave), x = mix(mix(-34, -15, down) + 3 * dwell, 0, leave), y = mix(mix(92, 26, down) - 4 * s.near, 15, leave);
  const focal = tall ? Math.min(1.22 * aspect, 0.6) : Math.min(1.02, 0.63 * aspect);
  // 河口的水线在画面里的位置（屏高单位，原点在画面中央）
  const cx = tall ? 0 : mix(Math.min(0.5 * aspect - 0.56, 0.3), 0, leave), cy = mix(tall ? -0.1 : -0.325, -0.2, leave);
  const bow = s.bow * 0.5, turn = 0.30 + 0.25 * s.bow, a = angleOf(s.lift);
  const lens: Lens = { pos: [x, y, z], focal, shift: [cx + (x * focal) / z, cy + (y * focal) / z - 0.02 * s.near + 0.004 * s.jolt] };
  return {
    realm: 'gorge', lens,
    values: {
      pole: [Math.cos(a), Math.sin(a), handOf(s.lift), s.drip], elbow: elbow(s.lift),
      head: [Math.cos(bow), Math.sin(bow), Math.cos(turn), -Math.sin(turn)],
      scan: [...s.scan, s.eye], splash: [s.splash, s.force, s.glory, 0.02 + 0.98 * clamp(s.eye)],
      boat: s.boat, lamp: s.lamp,
    },
  };
}
export const post = (p: number): Partial<Post> => ({ bloom: 0.2, exposure: mix(1.05, 1.2, ease(0.7, 1, p)), vignette: 0.32 });

/** 屏幕上一点是否落在戟上；slack 是多让出的几米 */
export function poleAt(l: Lens, v: View, x: number, y: number, lift: number, slack: number): boolean {
  const { from, dir } = rayAt(l, v, x, y), a = angleOf(lift);
  return [-1, 1].some(side => {
    const t = (PLANE + (side < 0 ? 5 : 0) - from[2]) / dir[2];
    if (t < 0) return false;
    const ex = (from[0] + dir[0] * t) * side - GRIP, ey = from[1] + dir[1] * t - handOf(lift);
    const along = ey * Math.sin(a) - ex * Math.cos(a), off = ex * Math.sin(a) + ey * Math.cos(a);
    return along > 5 && along < 82 && Math.abs(off) < (along > 34 ? 14 : 2) + slack;
  });
}
/** 画面高度相当于河口平面上的多少米 */
export const metres = (l: Lens): number => (l.pos[2] - PLANE) / l.focal;
/** 两柄戟交叉的地方 */
export const crossing = (lift: number): Vec3 => [0, clamp(handOf(lift) + GRIP * Math.tan(angleOf(lift)), 0, 118), PLANE + 5];
