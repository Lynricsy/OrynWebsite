import type { Lens, Post, Shot } from '../engine';
import type { Vec3 } from '../state';

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** 舱站成的弧：圆心在原点，舱距 22.5°，与井壁的肋同距。正面都朝 AUDIENCE，槽口从那里看是一条直线 */
const RADIUS = 7.6, STEP = Math.PI / 8, AUDIENCE = [0, 9] as const;
export const HUB = [0, 2.6] as const;
export const COUNT = 8;
export const VESSEL = { r: 1.15, top: 3.5, ring: 1.62 };
export const SITES = Array.from({ length: COUNT }, (_, k) => {
  const a = (k - 3.5) * STEP, x = RADIUS * Math.sin(a), z = -RADIUS * Math.cos(a);
  const fx = AUDIENCE[0] - x, fz = AUDIENCE[1] - z, n = Math.hypot(fx, fz);
  return { x, z, fx: fx / n, fz: fz / n };
});

export interface Pod {
  /** 0 待机 → 0.4 馈线走到舱前 → 0.6 光心点亮 → 1 光爬到井口 */
  power: number;
  /** 令牌环偏了多少弧度，0 = 槽口对准 */
  turn: number;
  /** 锁爪合拢 */
  grip: number;
  /** 被点名 */
  spot: number;
  /** 唤醒失败：光停在环下面，变红 */
  bad: number;
}
export interface Rig { pods: Pod[]; /** 已唤醒的舱有多亮 */ gain: number; /** 舱顶以上的导光管有多亮：光爬过之后退下来，齐亮时全开 */ blaze: number; alarm: number; /** 环顾的角度 */ look: number }

const site = new Float32Array(SITES.flatMap(s => [s.x, s.z, s.fx, s.fz]));
const glow = new Float32Array(32), gear = new Float32Array(32), feed = new Float32Array(32);
const WARM: Vec3 = [1, 0.75, 0.48], BLAZE: Vec3 = [1, 0.79, 0.54], IDLE: Vec3 = [0.035, 0.10, 0.11], RED: Vec3 = [1, 0.06, 0.03];
const CORE = 2.86, STUCK = 1.36, SKY = 92;

function pack(r: Rig): void {
  const full = clamp(r.blaze);
  r.pods.forEach((p, k) => {
    const i = k * 4, on = ease(0.38, 0.6, p.power), rise = clamp((p.power - 0.55) / 0.45);
    for (let c = 0; c < 3; c++) {
      glow[i + c] = mix(mix(IDLE[c]!, mix(WARM[c]!, BLAZE[c]!, full) * r.gain, on), RED[c]! * 1.5, p.bad);
      feed[i + c] = mix(WARM[c]!, RED[c]!, p.bad) * mix(0.03, 1, Math.min(1, r.gain));
    }
    glow[i + 3] = mix(CORE * (SKY / CORE) ** rise, STUCK, p.bad);
    feed[i + 3] = 1 - 0.92 * on;
    gear[i] = clamp(p.power / 0.4); gear[i + 1] = p.turn; gear[i + 2] = p.grip; gear[i + 3] = p.spot;
  });
}

/** 镜头关键帧：[进度, 位置 xyz, 看向 xyz, 焦距, 移轴 xy] */
type Key = [number, number, number, number, number, number, number, number, number, number];
const WIDE: Key[] = [
  [0.00, 0, 24, 6, 0, 0, -1.5, 1.0, 0, 0],
  [0.10, 0, 15, 8, 0, 0, -2, 1.0, 0, -0.03],
  [0.21, -0.5, 4.2, 9.2, 0, 2.2, -4, 0.98, 0, -0.17],
  [0.38, 0.6, 3.6, 8.8, 0.3, 2.2, -4, 1.0, 0, -0.17],
  [0.45, 2.0, 2.5, 6.0, 5.6, 1.9, -2.4, 1.15, 0, -0.14],
  [0.60, 2.9, 2.2, 3.9, 6.6, 1.8, -1.8, 1.2, 0, -0.1],
  [0.67, 0.3, 2.5, 9.0, 0.2, 2.3, -4, 0.96, 0, -0.17],
  [0.76, 0, 1.9, 10.2, 0, 4.1, -5, 0.84, 0, -0.16],
  [0.87, 0, 2.4, 10.2, 0, 10, -5, 0.78, 0, -0.15],
  [1.00, 0, 9, 9.4, 0, 34, -5, 0.74, 0, 0],
];
/** 手机竖屏：从高处俯看，弧在画面里立起来，八座舱才分得开 */
const TALL: Key[] = [
  [0.00, 0, 26, 5, 0, 0, -1.5, 0.5, 0, 0],
  [0.10, 0, 19, 7.5, 0, 0, -2.2, 0.47, 0, -0.08],
  [0.21, 0, 13, 9.4, 0, 1, -2.6, 0.44, 0, -0.2],
  [0.38, 0.3, 11.5, 9.4, 0, 1, -2.6, 0.44, 0, -0.2],
  [0.46, 2.6, 4.5, 7, 6.2, 1.8, -2, 0.62, 0, -0.17],
  [0.60, 3.2, 3.2, 5, 6.8, 1.8, -1.7, 0.62, 0, -0.15],
  [0.69, 0.2, 9, 9.6, 0, 1.4, -3, 0.42, 0, -0.2],
  [0.77, 0, 1.6, 10.2, 0, 4.6, -5, 0.36, 0, -0.16],
  [0.88, 0, 3, 10.2, 0, 13, -5, 0.36, 0, -0.1],
  [1.00, 0, 10, 9.4, 0, 36, -5, 0.38, 0, 0],
];

/** 三次样条：每一段首尾速度连续，镜头不在关键帧上停顿 */
function track(keys: Key[], p: number): number[] {
  const n = keys.length, j = keys.findIndex(k => k[0] > p), i = j < 0 ? n - 2 : Math.max(0, j - 1);
  const a = keys[i]!, b = keys[i + 1]!, h = b[0] - a[0], t = clamp((p - a[0]) / h), u = 1 - t;
  const slope = (k: number, c: number) => {
    const l = keys[Math.max(0, k - 1)]!, r = keys[Math.min(n - 1, k + 1)]!;
    return (r[c]! - l[c]!) / (r[0] - l[0]);
  };
  return a.map((_, c) => a[c]! * (1 + 2 * t) * u * u + slope(i, c) * h * t * u * u + b[c]! * t * t * (3 - 2 * t) - slope(i + 1, c) * h * t * t * u);
}

export function shot(p: number, aspect: number, r: Rig): Shot {
  const tall = aspect < 1;
  const [, x, y, z, tx, ty, tz, focal, sx, sy] = track(tall ? TALL : WIDE, p) as Key;
  // 环顾：绕井心走，看的方向多转一点，近处与远处因此有视差
  const c = Math.cos(r.look), s = Math.sin(r.look), swing = (a: number, b: number): [number, number] => [a * c + b * s, b * c - a * s];
  const [px, pz] = swing(x, z), [qx, qz] = swing(tx, tz);
  const dx = qx - px, dy = ty - y, dz = qz - pz;
  const lens: Lens = { pos: [px, y, pz], yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), focal: tall ? focal : focal * Math.min(1, aspect / 1.7), shift: [sx, sy] };
  pack(r);
  const lit = r.pods.reduce((n, q) => n + ease(0.38, 0.6, q.power) * (1 - q.bad), 0) / COUNT;
  return {
    realm: 'rig', lens,
    values: { site, glow, gear, feed, mood: [r.alarm, 1, 0.8, r.blaze], hub: [HUB[0], HUB[1], Math.max(...r.pods.map(q => Math.min(1, q.power * 6))) * (0.4 + 0.6 * lit)] },
  };
}
export const post = (r: Rig): Partial<Post> => ({ bloom: 0.2 + 0.05 * r.alarm + 0.08 * r.blaze, exposure: 1.05, vignette: 0.32 });
/** 减少动态效果时的机位：八座舱都在画面里 */
export const REST = 0.3;
