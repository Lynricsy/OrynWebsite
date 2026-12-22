/**
 * 分镜：每一章在自己的滚动区间里钉下若干世界状态，其余全部由插值得到。
 * 构图写在屏幕坐标里（屏高单位），再反算到世界，所以横屏竖屏各自成立。
 */
import {
  DUSK, EDGE, MIST, NIGHT, NOON, TOTALITY, orb, slab, world,
  type Mood, type Orb, type View, type World,
} from './world/state';

export interface Key { section: string; at: number; make: (v: View) => World }

const CAM: World['cam'] = [0, 1.2, 0];
const F = 1.6;
const aspect = (v: View): number => v.w / v.h;
export const portrait = (v: View): boolean => v.w < 820 || aspect(v) < 1;

/** 屏幕点 → 太阳方向（切线） */
const sunAt = (sx: number, sy: number, hz: number, r: number, power = 1): World['sun'] =>
  ({ x: sx / F, y: (sy - hz) / F, r: r / F, power });

/** 坐在水面上的球：给屏幕横坐标、屏幕半径与深度，反算出位置 */
function ball(sx: number, sr: number, z: number, rest: Partial<Orb> = {}): Orb {
  const k = F / -z;
  const r = sr / k;
  return orb({ x: sx / k, y: r, z, r, ...rest });
}

/** 立在远处水面上的碑，用屏幕宽度与顶端高度描述 */
function pillar(sx: number, halfW: number, top: number, hz: number, z = -40) {
  const k = F / -z;
  const h = (top - hz) / k + CAM[1];
  return slab({ x: sx / k, y: h / 2 - 0.2, z, hw: halfW / k, hh: h / 2 + 0.2, hd: 0.5, radius: 0.05 });
}

const base = (w: Partial<World>): World => world({ cam: CAM, focal: F, ...w, sun: w.sun ?? sunAt(0, 0.6, -0.1, 0.1, 0) });

/* ---------- 首屏：日冕里的品牌标 ---------- */
function mark(v: View): { x: number; y: number; r: number; hz: number } {
  return portrait(v)
    ? { x: -0.02, y: 0.225, r: Math.min(0.15, aspect(v) * 0.3), hz: 0.0 }
    : { x: Math.min(aspect(v) * 0.215, 0.42), y: 0.07, r: 0.225, hz: -0.225 };
}
function eclipse(v: View, over: Partial<World> = {}, moon: Partial<World['moon']> = {}): World {
  const m = mark(v);
  return base({
    horizon: m.hz,
    sun: sunAt(m.x, m.y, m.hz, m.r),
    moon: { x: 0, y: 0, lock: 1, cut: 0.36, far: 6.4, ...moon },
    corona: 0.85, stars: 0.6, clouds: 0.22, mood: TOTALITY,
    orbs: [orb({ glass: 0, awake: 0 })],
    slab: pillar(m.x + m.r * 0.8, m.r * 0.175, m.y + m.r * 0.99, m.hz),
    ...over,
  });
}

/* ---------- 线程：水面上的机器 ---------- */
export const THREAD_SLOTS = 6;
function threads(v: View): World {
  const hz = portrait(v) ? 0.17 : 0.02;
  const a = aspect(v) / 2;
  // 主球居中偏左，其余按远近散开；竖屏收拢成两列
  const spots: [number, number, number][] = portrait(v)
    ? [[-0.02, 0.085, -7.4], [-a * 0.62, 0.046, -11], [a * 0.62, 0.05, -10.5], [-a * 0.46, 0.04, -7], [a * 0.5, 0.042, -6.6], [a * 0.1, 0.02, -26]]
    : [[-a * 0.05, 0.17, -5.9], [-a * 0.60, 0.105, -7.4], [a * 0.52, 0.12, -6.9], [-a * 0.33, 0.058, -12], [a * 0.84, 0.072, -9.6], [a * 0.25, 0.044, -16]];
  const tints = [0, -0.6, 0.65, 0.25, -0.35, 0.5];
  return base({
    horizon: hz, stars: 1, spin: 0.05, mood: NIGHT,
    orbs: spots.map(([x, r, z], i) => ball(x, r, z, { tint: tints[i]! })),
    slab: slab({ on: 0, z: -40 }),
  });
}

/** 远处一排灯火：退到背景里的机器 */
function lights(v: View, n: number, awake: (i: number) => number, tint = 0.35): Orb[] {
  const a = aspect(v) / 2;
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 0.5) / n;
    const wob = Math.sin(i * 12.9898) * 0.5;
    const z = -13 - (Math.sin(i * 78.233) * 0.5 + 0.5) * 15;
    return ball((t * 2 - 1) * a * 1.02 + wob * 0.05, 0.02 + 0.10 / -z, z, { awake: awake(i), tint: tint + wob * 0.9 });
  });
}

const quiet = (v: View, hz: number, mood: Mood, over: Partial<World> = {}): World =>
  base({ horizon: hz, stars: 0.9, spin: 0.1, mood, orbs: lights(v, THREAD_SLOTS, i => (i % 3 === 1 ? 0.12 : 0.9)), slab: slab({ on: 0, z: -9 }), ...over });

/* ---------- 三种寿命 ---------- */
const lifeHorizon = (v: View): number => (portrait(v) ? 0.25 : 0.09);
export function lifeSpots(v: View): [number, number, number][] {
  const a = aspect(v) / 2;
  return portrait(v)
    ? [[-a * 0.66, 0.045, -8], [0, 0.066, -7], [a * 0.64, 0.056, -7.4]]
    : [[-a * 0.58, 0.085, -9.4], [0, 0.135, -8], [a * 0.56, 0.115, -8.6]];
}

export const keys: Key[] = [
  { section: 'top', at: 0, make: v => eclipse(v) },
  // 月盘先合拢，再离开日面落到水上，变成第一台机器
  { section: 'top', at: 0.8, make: v => eclipse(v, { corona: 0.75, sun: { ...eclipse(v).sun, power: 0 } }, { cut: 1.06 }) },
  { section: 'top', at: 1, make: v => eclipse(v, { corona: 0.6, stars: 0.9, clouds: 0.1, sun: { ...eclipse(v).sun, power: 0 } }, { cut: 1.06, far: 2 }) },
  { section: 'threads', at: 0.18, make: threads },
  { section: 'threads', at: 1, make: threads },
  { section: 'workbench', at: 0.05, make: v => quiet(v, -0.36, NIGHT) },
  { section: 'workbench', at: 1, make: v => quiet(v, -0.36, NIGHT, { spin: 0.14 }) },
  { section: 'steps', at: 0.2, make: v => quiet(v, -0.24, NIGHT, { spin: 0.18 }) },
  { section: 'steps', at: 1, make: v => quiet(v, -0.24, NIGHT, { spin: 0.24 }) },
  { section: 'takeover', at: 0.1, make: v => quiet(v, -0.36, NIGHT, { spin: 0.28 }) },
  { section: 'takeover', at: 1, make: v => quiet(v, -0.36, NIGHT, { spin: 0.32 }) },
  { section: 'night', at: 0, make: v => base({ horizon: portrait(v) ? -0.42 : -0.3, stars: 1.15, spin: 0.4, mood: NIGHT, orbs: lights(v, portrait(v) ? 6 : 10, () => 0.25) }) },
  { section: 'night', at: 0.72, make: v => base({ horizon: portrait(v) ? -0.42 : -0.3, stars: 1.15, spin: 1.15, mood: NIGHT, orbs: lights(v, portrait(v) ? 6 : 10, () => 1) }) },
  { section: 'night', at: 1, make: v => base({ horizon: portrait(v) ? -0.42 : -0.3, stars: 0.25, spin: 1.4, clouds: 0.4, mood: EDGE, sun: sunAt(-1.3, 0.75, -0.34, 0.03, 0), orbs: lights(v, portrait(v) ? 6 : 10, i => (i % 2 ? 0.3 : 0.8)) }) },
  { section: 'made', at: 0.05, make: () => base({ horizon: -0.34, salt: 0.9, clouds: 0.3, mood: MIST, sun: sunAt(-1.3, 0.75, -0.34, 0.03, 0.5) }) },
  { section: 'made', at: 1, make: () => base({ horizon: -0.34, salt: 1, clouds: 0.5, mood: MIST, sun: sunAt(-1.2, 0.75, -0.34, 0.03, 0.6) }) },
  { section: 'devices', at: 0.1, make: () => base({ horizon: -0.32, salt: 1, clouds: 0.7, mood: NOON, sun: sunAt(-1.1, 0.8, -0.32, 0.03, 0.7) }) },
  { section: 'lives', at: 0.15, make: v => base({
    horizon: lifeHorizon(v), salt: 1, clouds: 0.6, mood: NOON, sun: sunAt(-1.15, 0.72, lifeHorizon(v), 0.03, 0.7),
    orbs: lifeSpots(v).map(([x, r, z], i) => ball(x, r, z, { awake: 1, tint: [-0.8, 0, 0.7][i]!, frost: 0 })),
  }) },
  { section: 'lives', at: 1, make: v => base({
    horizon: lifeHorizon(v), salt: 1, clouds: 0.6, mood: NOON, sun: sunAt(-1.0, 0.68, lifeHorizon(v), 0.03, 0.7),
    orbs: lifeSpots(v).map(([x, r, z], i) => ball(x, i === 0 ? r * 0.02 : r, z, { awake: 1, tint: [-0.8, 0, 0.7][i]!, frost: i === 1 ? 1 : 0 })),
  }) },
  { section: 'vault', at: 0.1, make: () => base({ horizon: -0.2, salt: 0.75, clouds: 0.8, mood: DUSK, sun: sunAt(-0.95, 0.1, -0.2, 0.04, 0.55) }) },
  { section: 'vault', at: 1, make: () => base({ horizon: -0.2, salt: 0.5, clouds: 0.8, mood: DUSK, sun: sunAt(-0.9, 0.02, -0.2, 0.04, 0.4) }) },
  // 太阳沉到地平线下，黑月在夜空里悄悄就位，等着下一次全食
  { section: 'everything', at: 0.02, make: () => base({ horizon: -0.4, stars: 0.4, spin: 1.7, mood: NIGHT, sun: sunAt(-0.9, -0.46, -0.4, 0.04, 0) }) },
  { section: 'everything', at: 1, make: v => ({ ...eclipse(v, { corona: 0, stars: 0.4, spin: 1.9, clouds: 0, mood: NIGHT }), sun: { ...eclipse(v).sun, power: 0 }, slab: { ...eclipse(v).slab, on: 0 } }) },
  // 收场：全食重现，光从月缘撕开
  { section: 'deploy', at: 0.1, make: v => eclipse(v, { corona: 0.8, mood: TOTALITY }) },
  { section: 'deploy', at: 1, make: v => eclipse(v, { corona: 0.7, stars: 0.2, clouds: 0.4, mood: EDGE }, { x: -0.13, y: 0.05 }) },
];
