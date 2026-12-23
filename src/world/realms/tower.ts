import { rotation, type Lens, type Post, type Shot } from '../engine';
import { rayAt } from '../lens';
import type { Vec3, View } from '../state';

const DAY = 1440, TAU = 2 * Math.PI, DEG = Math.PI / 180;
export const HAND_Z = 3.3, DECK = -20.5, FRONT = 6, DISC = -23.35;
/** 钟锤：抬着、被挡住、碰到钟；挡杆：立着、放下、收走（弧度，逆时针为正） */
export const HAMMER = { rest: 0.42, held: 0.17, hit: -0.10 } as const;
export const FINGER = { up: 1.16, down: 1.95, away: 2.75 } as const;
/** 钟口：机器从这里落出来 */
export const MOUTH: Vec3 = [-1, -10.5, -2.2];
export const BALL = 2;
export const ORBS = 6;

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const ease = (a: number, b: number, p: number): number => { const x = clamp((p - a) / (b - a)); return x * x * x * (x * (6 * x - 15) + 10); };
const mod = (x: number, n: number): number => ((x % n) + n) % n;

/* ---------- 轮系 ---------- */
/** 着色器用同一对模数。走时轮系 15:45 与 12:48，中心距相等，合起来正好 12:1 */
const M = 6.86 / 30, MB = 0.35;
const at = (from: readonly [number, number], dir: number, d: number): [number, number] => [from[0] + d * Math.cos(dir), from[1] + d * Math.sin(dir)];
/** 主动轮转角 a、齿数 n，从动轮在 dir 方向上、齿数 k：让从动轮的齿槽正对主动轮的齿 */
const mesh = (a: number, n: number, k: number, dir: number): number => dir + Math.PI - Math.PI / k + ((dir - a) * n) / k;
const UP = 146 * DEG, SIDE = 34 * DEG, LOW = -60 * DEG;
const CROSS = at([0, 0], UP, 30 * M), DIAL24 = at([0, 0], SIDE, 30 * M), GREAT = at(CROSS, LOW, 54 * MB);
const wheel = new Float32Array(32);
function train(time: number): Float32Array {
  // 只取到一圈以内再算，分针转几千圈后角度仍然精确；一周里每个齿轮都转整数圈
  const t = mod(time, 7 * DAY * 8), min = (-TAU * t) / 60;
  const cross = mesh(min, 15, 45, UP), hour = mesh(cross, 12, 48, UP + Math.PI), day = mesh(hour, 20, 40, SIDE), great = mesh(cross, 12, 96, LOW);
  [[0, 0, hour, 48], [...CROSS, cross, 12], [...CROSS, cross, 45], [0, 0, min, 15], [...DIAL24, day, 40], [0, 0, hour, 20], [...GREAT, great, 96], [...CROSS, cross, 12]]
    .forEach((w, i) => wheel.set([w[0]!, w[1]!, mod(w[2]!, TAU), w[3]!], i * 4));
  return wheel;
}

/* ---------- 一天的光 ---------- */
type C = readonly [number, number, number];
/** 小时、天顶、天边、日或月、乳白玻璃。夜里钟面靠自己的灯亮着 */
const HOURS: readonly (readonly [number, C, C, C, C])[] = [
  [0, [0.0035, 0.007, 0.022], [0.010, 0.020, 0.050], [0.30, 0.40, 0.58], [0.21, 0.27, 0.38]],
  [4.2, [0.007, 0.014, 0.045], [0.040, 0.050, 0.110], [0.16, 0.20, 0.32], [0.17, 0.21, 0.31]],
  [5.6, [0.030, 0.060, 0.170], [0.52, 0.30, 0.34], [0.55, 0.26, 0.20], [0.34, 0.30, 0.40]],
  [6.8, [0.070, 0.150, 0.360], [0.88, 0.60, 0.50], [1.70, 0.95, 0.55], [0.66, 0.60, 0.66]],
  [9, [0.022, 0.095, 0.330], [0.13, 0.32, 0.64], [2.10, 1.75, 1.30], [0.52, 0.72, 0.98]],
  [13, [0.026, 0.120, 0.410], [0.17, 0.40, 0.74], [2.30, 2.10, 1.80], [0.60, 0.82, 1.06]],
  [16.6, [0.055, 0.140, 0.360], [0.62, 0.55, 0.50], [2.10, 1.45, 0.85], [0.84, 0.84, 0.88]],
  [18.4, [0.050, 0.085, 0.240], [0.95, 0.40, 0.26], [1.50, 0.58, 0.28], [0.60, 0.46, 0.52]],
  [19.8, [0.014, 0.024, 0.080], [0.120, 0.090, 0.180], [0.10, 0.10, 0.16], [0.22, 0.24, 0.36]],
  [24, [0.0035, 0.007, 0.022], [0.010, 0.020, 0.050], [0.30, 0.40, 0.58], [0.21, 0.27, 0.38]],
];
function light(time: number): { top: C; low: C; key: C; milk: C; night: number; arc: number } {
  const h = mod(time, DAY) / 60, i = Math.max(0, HOURS.findLastIndex(k => k[0] <= h)), a = HOURS[i]!, b = HOURS[Math.min(i + 1, HOURS.length - 1)]!;
  const t = b[0] > a[0] ? (h - a[0]) / (b[0] - a[0]) : 0, s = t * t * (3 - 2 * t);
  const c = (k: 1 | 2 | 3 | 4): C => [0, 1, 2].map(j => mix(a[k][j]!, b[k][j]!, s)) as unknown as C;
  // 日与月轮流走同一道弧：19 点前后与 5 点前后交接，那时两者都暗
  const day = h > 4.9 && h < 19.4;
  return { top: c(1), low: c(2), key: c(3), milk: c(4), night: clamp(h < 12 ? (6.2 - h) / 1.8 : (h - 18.6) / 1.6), arc: day ? h - 12 : mod(h, 24) - (h > 12 ? 24 : 0) };
}

/* ---------- 镜头 ---------- */
/** 让世界里的一点落在画面的 (sx, sy)（屏高单位，原点在画面中央），只用移轴，竖线始终竖直 */
function aim(pos: Vec3, yaw: number, focal: number, p: Vec3, sx: number, sy: number): Lens {
  const l: Lens = { pos, yaw, focal }, m = rotation(l), d = [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]];
  const along = (i: number): number => m[i]! * d[0]! + m[i + 1]! * d[1]! + m[i + 2]! * d[2]!, k = focal / -along(6);
  return { ...l, shift: [sx - along(0) * k, sy - along(3) * k] };
}

export interface Pose {
  /** 从周一零点起的分钟数，连续、不折回：指针、齿轮、天色全从它来 */
  time: number;
  /** 分针每秒走过的弧度，用来画拖影 */
  speed: number;
  touch: [number, number];
  hammer: number; finger: number; jewel: number; waiting: number;
  /** 冲击波走了多远、多强；钟身晃动；钟身的光；画面的一震 */
  wave: [number, number, number, number]; jolt: number;
  /** 镜头凑近钟口的程度 */
  lean: number;
  today: number;
  days: Float32Array; orbs: Float32Array; glow: Float32Array; count: number;
}

export const pitchOf = (aspect: number): number => (aspect < 1 ? 6.5 : 5.3);
/**
 * 0→0.24 从钟面跟前退开；0.24→0.6 停在厅里，极慢地推近；0.66→1 朝钟面的上半推过去，夜空充满画面。
 */
export function shot(p: number, aspect: number, s: Pose): Shot {
  const tall = aspect < 1, near = (1 - clamp(p / 0.27)) ** 3, dwell = clamp((p - 0.2) / 0.45), leave = ease(0.6, 1.02, p);
  const home: Vec3 = tall ? [5, -16.8, 58] : [21, -17, 46];
  const pos: Vec3 = [
    mix(mix(home[0], home[0] + 5, near), 3, leave), mix(mix(home[1], -13, near), -4, leave) + 0.25 * s.lean,
    mix(mix(home[2], 24, near) - 1.6 * dwell - (tall ? 5 : 13) * s.lean, 15, leave),
  ];
  const yaw = mix(mix(tall ? 0.085 : 0.37, 0.5, near), 0.06, leave);
  const k = tall ? 0.0193 * aspect : Math.min(0.0186, 0.0116 * aspect), focal = k * (tall ? 58.2 : 50.5);
  const cx = tall ? 0 : Math.min(0.5 * aspect - 0.445, 0.46), cy = tall ? clamp(0.085 + 0.45 * (aspect - 0.462), 0.06, 0.14) : 0.048;
  const lens = aim(pos, yaw, focal, [0, mix(-5 * s.lean, 7, leave), 0], mix(mix(cx, 0.1, near), tall ? 0 : 0.12, leave), mix(mix(cy, 0, near), 0, leave) + 0.0035 * s.jolt);
  const l = light(s.time), g = [0, 1, 2].map(j => 0.62 * l.low[j]! + 0.38 * l.top[j]! + 0.12 * l.key[j]!) as unknown as C;
  // 日月的方位以停留时的镜头为准：正午它正在钟面上半的正后方
  const x = l.arc * 2.4 + 1, y = 9.5 - 0.42 * l.arc * l.arc, n = Math.hypot((x - home[0]) / home[2], (y - home[1]) / home[2], 1);
  const spin = TAU * mod(s.time, 60) / 60, short = TAU * mod(s.time, 720) / 720;
  return {
    realm: 'tower', lens,
    values: {
      wheel: train(s.time), hand: [spin, short, s.touch[0], s.touch[1]], blur: Math.min(1.6, Math.abs(s.speed) * 0.014),
      top: l.top, low: l.low, key: l.key, glow: g, milk: l.milk, fill: [0.52 - 0.22 * l.night, 0.66 - 0.24 * l.night, 0.84 - 0.24 * l.night],
      sun: [(x - home[0]) / home[2] / n, (y - home[1]) / home[2] / n, -1 / n],
      air: [l.night, mod(s.time, 7 * DAY) * 0.0032, 1, TAU * mod(s.time, DAY) / DAY],
      mech: [s.hammer, s.finger, s.jewel, s.waiting], wave: s.wave,
      week: [pitchOf(aspect), (s.today - 3) * pitchOf(aspect), tall ? 2.35 : 2.1, TAU * (mod(s.time, DAY) - 720) / DAY],
      day: s.days, orb: s.orbs, orbGlow: s.glow, orbs: { int: s.count },
    },
  };
}
export const post = (p: number): Partial<Post> => ({ bloom: 0.2, exposure: mix(1.15, 1, ease(0, 0.25, p)), vignette: 0.34 });

/** 屏幕上一点落在 z 平面上的哪里 */
export function onPlane(l: Lens, v: View, x: number, y: number, z: number): [number, number] {
  const { from, dir } = rayAt(l, v, x, y), t = (z - from[2]) / dir[2];
  return [from[0] + dir[0] * t, from[1] + dir[1] * t];
}
