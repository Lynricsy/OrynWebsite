/**
 * 分镜：每一章在自己的滚动区间里钉下若干世界状态，其余全部由插值得到。
 * 构图写在屏幕坐标里（屏高单位），再反算到世界，所以横屏竖屏各自成立。
 */
import {
  DUSK, EDGE, MIST, NIGHT, NOON, TOTALITY, orb, slab, world,
  type Orb, type View, type World,
} from './world/state';

export interface Key { section: string; at: number; make: (v: View) => World; /** 到下一个状态之间不再缓动：路径本身已经是平滑曲线的采样 */ path?: boolean }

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
    ? { x: -0.02, y: 0.225, r: Math.min(0.17, aspect(v) * 0.33), hz: 0.0 }
    : { x: Math.min(aspect(v) * 0.215, 0.42), y: 0.085, r: 0.265, hz: -0.25 };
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

/* ---------- 三种寿命 ---------- */
const lifeHorizon = (v: View): number => (portrait(v) ? 0.25 : 0.09);
export function lifeSpots(v: View): [number, number, number][] {
  const a = aspect(v) / 2;
  return portrait(v)
    ? [[-a * 0.66, 0.045, -8], [0, 0.066, -7], [a * 0.64, 0.056, -7.4]]
    : [[-a * 0.60, 0.105, -8.8], [0, 0.17, -7.2], [a * 0.58, 0.14, -7.8]];
}

/* ---------- 白天：晨雾 → 正午 → 落日 ---------- */
/** 品牌标真的立在盐原上：黑球半径 rm 米，镜头在 far 米外 */
function landmark(sx: number, hz: number, far: number, rm: number, over: Partial<World>): World {
  const x = (sx * far) / F;
  return base({
    horizon: hz, salt: 1, cam: [0, 1.7, 0],
    orbs: [orb({ x, y: rm * 0.985, z: -far, r: rm, glass: 0, awake: 0 })],
    moon: { x: 0, y: 0, lock: 0, cut: 0.36, far: 2 },
    slab: slab({ x: x + rm * 0.8, y: rm, z: -far, hw: rm * 0.175, hh: rm, hd: rm * 0.175, radius: rm * 0.02 }),
    ...over,
  });
}
const dawn = (v: View): World => landmark(portrait(v) ? 0.02 : aspect(v) * 0.27, portrait(v) ? -0.3 : -0.32, 260, portrait(v) ? 38 : 82,
  { clouds: 0.7, mood: MIST, sun: sunAt(-0.62, 0.02, -0.32, 0.03, 0.4) });
const noon = (v: View): World => landmark(portrait(v) ? 0.02 : aspect(v) * 0.30, portrait(v) ? 0.02 : -0.24, 150, portrait(v) ? 19 : 62,
  { clouds: 0.95, mood: NOON, sun: sunAt(-1.0, 0.75, -0.24, 0.03, 0.75) });
/** t：0 太阳压着水面，1 只剩余光 */
function dusk(v: View, t: number): World {
  const hz = lifeHorizon(v), a = aspect(v) / 2;
  return base({
    horizon: hz, salt: 0.04, stars: 0.25 + 0.5 * t, clouds: 0.55, mood: DUSK, ripple: 0.8,
    sun: sunAt(-a * 0.29, hz + 0.03 - 0.09 * t, hz, portrait(v) ? 0.034 : 0.058, (portrait(v) ? 0.2 : 0.36) * (1 - 0.7 * t)),
    // 沙箱用完即焚，orb 睡去结霜，box 一直亮着
    orbs: lifeSpots(v).map(([x, r, z], i) => ball(x, i === 0 ? r * (1 - 0.98 * t) : r, z, { awake: i === 1 ? 1 - 0.85 * t : 1, tint: [-0.8, 0.1, 0.8][i]!, frost: i === 1 ? t : 0 })),
    slab: slab({ on: 0, z: -40 }),
  });
}

/* ---------- 冲向碑缝 ---------- */
const FLIGHT = 28;
/** 距离按指数缩短，所以碑的视大小匀加速地涨：先是远处的一根竖线，最后只剩那道光 */
function flight(v: View, t: number): World {
  const rest = eclipse(v), e = t * t * (3 - 2 * t), far = -rest.slab.z - rest.slab.hd;
  const dist = far * (0.9 / far) ** (t ** 1.35);
  const m = (a: number, b: number, k = e) => a + (b - a) * k;
  const swing = Math.min(1, t * 1.9), k = swing * swing * (3 - 2 * swing);
  return {
    ...rest,
    cam: [m(0, rest.slab.x, k), 1.2 + 0.9 * e, dist - far],
    horizon: m(rest.horizon, -0.12, k),
    // 太阳在无穷远：镜头平移时保持它与碑的方位，再慢慢落到碑后
    sun: { ...rest.sun, x: m(rest.sun.x, 0, k), y: m(rest.sun.y, 0.34, k), r: m(rest.sun.r, rest.sun.r * 1.35), power: m(1, 0, Math.min(1, t * 4)) },
    moon: { ...rest.moon, cut: m(rest.moon.cut, 1.06, Math.min(1, t * 3)) },
    slab: { ...rest.slab, hh: rest.slab.hh + 30 * e, y: rest.slab.y + 30 * e, seam: 2.6 * t * t, glow: [1, 0.94, 0.84] },
    ripple: 1 + t,
  };
}

const all: Key[] = [
  { section: 'top', at: 0, make: v => eclipse(v) },
  { section: 'top', at: 0.16, make: v => eclipse(v), path: true },
  ...Array.from({ length: FLIGHT }, (_, i): Key => { const t = (i + 1) / FLIGHT; return { section: 'top', at: 0.16 + 0.84 * t, make: v => flight(v, t), path: i < FLIGHT - 1 }; }),
  // 平原在几段旅程里分别出现，每段开头先就位，免得插值穿帮
  { section: 'steps', at: 0.5, make: threads },
  { section: 'threads', at: 0, make: threads },
  { section: 'threads', at: 1, make: threads },
  { section: 'night', at: 0.5, make: dawn },
  { section: 'made', at: 0.1, make: dawn },
  { section: 'devices', at: 0, make: noon },
  { section: 'devices', at: 0.6, make: noon },
  { section: 'lives', at: 0.1, make: v => dusk(v, 0) },
  { section: 'lives', at: 0.45, make: v => dusk(v, 0) },
  { section: 'lives', at: 1, make: v => dusk(v, 1) },
  // 黑月在夜空里悄悄就位，等着下一次全食
  { section: 'vault', at: 0.5, make: () => base({ horizon: -0.4, stars: 0.4, spin: 1.7, mood: NIGHT, sun: sunAt(-0.9, -0.46, -0.4, 0.04, 0) }) },
  { section: 'everything', at: 0.02, make: () => base({ horizon: -0.4, stars: 0.4, spin: 1.7, mood: NIGHT, sun: sunAt(-0.9, -0.46, -0.4, 0.04, 0) }) },
  { section: 'everything', at: 1, make: v => ({ ...eclipse(v, { corona: 0, stars: 0.4, spin: 1.9, clouds: 0, mood: NIGHT }), sun: { ...eclipse(v).sun, power: 0 }, slab: { ...eclipse(v).slab, on: 0 } }) },
  // 收场：全食重现，光从月缘撕开
  { section: 'deploy', at: 0.1, make: v => eclipse(v, { corona: 0.8, mood: TOTALITY }) },
  { section: 'deploy', at: 1, make: v => eclipse(v, { corona: 0.7, stars: 0.2, clouds: 0.4, mood: EDGE, sun: { ...eclipse(v).sun, power: 2.6 } }, { x: 0.085, y: -0.075 }) },
];
/** 减少动态效果时去掉冲镜，首屏停在全食 */
export const keys = (calm: boolean): Key[] => (calm ? all.filter(k => k.section !== 'top' || k.at === 0) : all);

/** 开场：黑暗里只剩一颗贝利珠，合拢成全食，日冕绽开，最后缺口透光、品牌标成形。t 为 0..1 */
export function eclipseIntro(w: World, t: number): World {
  const r = (a: number, b: number) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
  const bead = 1 - r(0.05, 0.42), open = r(0.56, 0.8);
  return {
    ...w,
    sun: { ...w.sun, power: bead > 0 ? 4.5 * r(0.03, 0.2) + open * w.sun.power : open * w.sun.power },
    moon: { ...w.moon, x: 0.30 * bead, y: -0.24 * bead, cut: 1.06 + (w.moon.cut - 1.06) * open },
    corona: w.corona * r(0.24, 0.62), stars: w.stars * r(0.2, 0.6), clouds: w.clouds * r(0.1, 0.5),
    exposure: w.exposure * (0.35 + 0.65 * r(0.2, 0.7)),
  };
}
