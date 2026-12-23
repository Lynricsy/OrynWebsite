/**
 * 世界状态：一组可插值的数。每一章声明自己要的状态，滚动在相邻两章之间插值，画面因此处处连续、可倒放。
 *
 * 坐标约定：y 向上，水面是 y = 0，镜头朝 -z。屏幕坐标一律用「屏高单位」，原点在画面中心，y 向上。
 */

export type Vec3 = [number, number, number];

export interface Orb {
  x: number;
  y: number;
  z: number;
  r: number;
  /** 0 = 黑月，1 = 玻璃 */
  glass: number;
  /** 光标亮度 */
  awake: number;
  frost: number;
  /** 色温：-1 冷 .. 1 暖 */
  tint: number;
}

export interface Slab {
  x: number;
  y: number;
  z: number;
  /** 半宽 / 半高 / 半厚 */
  hw: number;
  hh: number;
  hd: number;
  radius: number;
  on: number;
  screen: number;
  seam: number;
  glow: Vec3;
}

export interface Mood {
  zenith: Vec3;
  mid: Vec3;
  horizon: Vec3;
  band: Vec3;
}

export interface World {
  cam: Vec3;
  /** 地平线在画面中的高度（屏高单位，0 = 正中） */
  horizon: number;
  /** 焦距（屏高单位） */
  focal: number;
  sun: { x: number; y: number; r: number; /** 光球亮度 */ power: number };
  /** 黑月相对太阳圆心的偏移（太阳角半径单位）；lock = 1 时 orb[0] 被钉在这个方向上 */
  moon: { x: number; y: number; lock: number; /** 切口位置（月半径单位，≥ 1 不切） */ cut: number; /** 月亮距离的自然对数：几百米外到眼前要按比例走，不能线性 */ far: number };
  corona: number;
  stars: number;
  spin: number;
  clouds: number;
  salt: number;
  ripple: number;
  exposure: number;
  mood: Mood;
  slab: Slab;
  orbs: Orb[];
  /** 球的外壳：x 球里套球 y 切面晶体 z 没有外壳，只剩光标；全 0 是普通玻璃 */
  shell: Vec3;
}

export const MAX_ORBS = 12;

/** 月盘比日盘略大，全食时才盖得严 */
export const MOON_OVER_SUN = 1.035;

/* ---------- 天光 ---------- */

/** 全食：天顶墨蓝，地平线一圈 360° 的暮光 */
export const TOTALITY: Mood = {
  zenith: [0.0030, 0.0075, 0.0120],
  mid: [0.0085, 0.030, 0.042],
  horizon: [0.040, 0.085, 0.098],
  band: [0.50, 0.25, 0.10],
};
/** 深夜：暮光退尽，只剩一点冷青 */
export const NIGHT: Mood = {
  zenith: [0.0018, 0.0034, 0.0058],
  mid: [0.0042, 0.0092, 0.0145],
  horizon: [0.013, 0.027, 0.036],
  band: [0.022, 0.034, 0.038],
};
/** 天将亮：冷青里透出第一层光 */
export const EDGE: Mood = {
  zenith: [0.004, 0.0085, 0.0135],
  mid: [0.014, 0.032, 0.044],
  horizon: [0.075, 0.105, 0.112],
  band: [0.22, 0.17, 0.12],
};
/** 正午盐原：高调、干净 */
export const NOON: Mood = {
  zenith: [0.13, 0.3, 0.44],
  mid: [0.42, 0.58, 0.67],
  horizon: [0.86, 0.9, 0.9],
  band: [0.08, 0.07, 0.05],
};
/** 晨雾：几乎没有天色，只有一层奶白 */
export const MIST: Mood = {
  zenith: [0.34, 0.46, 0.54],
  mid: [0.56, 0.66, 0.7],
  horizon: [0.92, 0.86, 0.76],
  band: [0.3, 0.17, 0.07],
};
/** 落日入水：蓝调时刻里一线烧红 */
export const DUSK: Mood = {
  zenith: [0.006, 0.015, 0.027],
  mid: [0.016, 0.028, 0.044],
  horizon: [0.085, 0.056, 0.052],
  band: [0.50, 0.17, 0.045],
};

export const orb = (o: Partial<Orb> = {}): Orb => ({ x: 0, y: 0.6, z: -8, r: 0, glass: 1, awake: 1, frost: 0, tint: 0, ...o });

export const slab = (s: Partial<Slab> = {}): Slab => ({
  x: 0, y: 1, z: -9, hw: 0.1, hh: 1, hd: 0.1, radius: 0.012, on: 1, screen: 0, seam: 0, glow: [0.62, 0.78, 0.86], ...s,
});

export const world = (w: Partial<World> = {}): World => ({
  cam: [0, 1.5, 0],
  horizon: -0.12,
  focal: 1.6,
  sun: { x: 0, y: 0.2, r: 0.1, power: 1 },
  moon: { x: 0, y: 0, lock: 0, cut: 1.05, far: 2 },
  corona: 0,
  stars: 0,
  spin: 0,
  clouds: 0,
  salt: 0,
  ripple: 1,
  exposure: 1,
  mood: NIGHT,
  slab: slab({ on: 0 }),
  orbs: [],
  shell: [0, 0, 0],
  ...w,
});

/* ---------- 插值 ---------- */

type Mixable = number | Mixable[] | { [k: string]: Mixable };

function mixAny(a: Mixable, b: Mixable, t: number): Mixable {
  if (typeof a === 'number') return a + ((b as number) - a) * t;
  if (Array.isArray(a)) return a.map((v, i) => mixAny(v, (b as Mixable[])[i]!, t));
  const out: { [k: string]: Mixable } = {};
  for (const k in a) out[k] = mixAny(a[k]!, (b as { [k: string]: Mixable })[k]!, t);
  return out;
}

/** 两边的球按下标一一对应；少的一侧用「同位置、半径 0」补齐，于是新球是从原地长出来的。 */
function pad(list: readonly Orb[], other: readonly Orb[]): Orb[] {
  const out = list.slice();
  for (let i = list.length; i < other.length; i++) out.push({ ...other[i]!, r: 0, awake: 0 });
  return out;
}

export function mixWorld(a: World, b: World, t: number): World {
  if (t <= 0 && a.orbs.length >= b.orbs.length) return a;
  if (t >= 1 && b.orbs.length >= a.orbs.length) return b;
  const A = { ...a, orbs: pad(a.orbs, b.orbs) };
  const B = { ...b, orbs: pad(b.orbs, a.orbs) };
  return mixAny(A as unknown as Mixable, B as unknown as Mixable, t) as unknown as World;
}

/* ---------- 投影（与着色器同一套镜头） ---------- */

export interface View { w: number; h: number }

export interface ScreenPoint { x: number; y: number; /** 每个世界单位对应的 CSS 像素 */ scale: number }

export function project(w: World, v: View, p: readonly [number, number, number]): ScreenPoint {
  const depth = Math.max(w.cam[2] - p[2], 0.01);
  const k = w.focal / depth;
  return {
    x: v.w / 2 + (p[0] - w.cam[0]) * k * v.h,
    y: v.h / 2 - ((p[1] - w.cam[1]) * k + w.horizon) * v.h,
    scale: k * v.h,
  };
}

/** 屏幕上的一点（CSS 像素）落在水面的哪里；天空返回 null */
export function unprojectWater(w: World, v: View, x: number, y: number): [number, number] | null {
  const py = 0.5 - y / v.h - w.horizon;
  if (py > -0.012) return null;
  const t = (w.cam[1] * w.focal) / -py;
  return [w.cam[0] + ((x - v.w / 2) / v.h / w.focal) * t, w.cam[2] - t];
}
