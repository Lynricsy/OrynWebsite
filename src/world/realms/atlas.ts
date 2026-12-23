import { toScreen } from '../lens';
import type { Lens, Post, Shot } from '../engine';

type V3 = [number, number, number];
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 3.7) * 43758.5453; return s - Math.floor(s); };

/** 六片星座：中心、各星相对中心的位置、连线，以及在尘里吹出的空腔有多深。次序与功能索引的六组一致，组内一颗星对应一条功能。 */
const FIGURES: { at: V3; stars: [number, number][]; lines: [number, number][]; hollow?: number }[] = [
  { at: [-4.9, 2.3, 1], stars: [[-1.4, 1.25], [-0.55, 0.5], [0.3, -0.12], [1.05, -0.8], [1.6, -1.5], [-1.6, -0.55], [0.5, 1.2], [1.55, 1.45]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [1, 5], [1, 6], [6, 7]] },
  { at: [0.4, 4.1, -5], hollow: 0.25, stars: [[-2.1, 1.0], [-1.25, 0.8], [-0.55, 0.3], [0.15, 0], [0.4, -0.95], [1.65, -0.9], [1.8, 0.25]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]] },
  { at: [5.2, 1.4, 0], stars: [[1.0, 1.6], [1.55, 0.85], [1.35, -0.05], [0.55, 0.6], [0.15, -0.1], [-0.05, -0.85], [-0.5, -1.5], [-1.3, -1.6], [-1.75, -0.95]], lines: [[0, 3], [1, 3], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8]] },
  { at: [-5.6, -3.0, -3], stars: [[-1.15, 1.05], [0.8, 1.25], [-0.5, 0], [0, 0.12], [0.5, 0.25], [-0.95, -1.45], [1.15, -1.3], [-0.1, 1.85]], lines: [[7, 0], [7, 1], [0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6]] },
  { at: [-0.2, -1.5, 3], stars: [[-1.75, 0.35], [-0.95, -0.6], [-0.1, 0.25], [0.7, -0.75], [1.6, 0.3], [1.0, 1.25], [-0.7, 1.35]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [2, 6]] },
  { at: [4.4, -4.4, -2], stars: [[0, -1.6], [-0.85, -0.45], [-0.75, 0.65], [0.05, 1.4], [0.9, 0.75], [0.7, -0.35], [1.6, -1.1]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 6]] },
];
export interface Star { group: number; at: V3; size: number }
export const STARS: Star[] = [];
/** 连线：全局星号 */
export const LINES: { group: number; ends: [number, number] }[] = [];
for (const [g, f] of FIGURES.entries()) {
  const first = STARS.length;
  for (const [x, y] of f.stars) {
    const n = STARS.length;
    STARS.push({ group: g, at: [f.at[0] + x, f.at[1] + y, f.at[2] + (hash(n) - 0.5) * 1.8], size: 0.55 + 0.75 * hash(n + 50) ** 2 });
  }
  for (const [a, b] of f.lines) LINES.push({ group: g, ends: [first + a, first + b] });
}
export const CENTERS: readonly V3[] = FIGURES.map(f => f.at);

/** 镜头绕着目标点：dist 是距离，yaw / pitch 是环绕角，shift 决定目标落在画面的哪里（屏高单位） */
export interface Pose { at: V3; dist: number; yaw: number; pitch: number; shift: [number, number] }
const focalOf = (aspect: number) => (aspect < 1 ? 1.05 : 1.35);

/** 把一组星装进星图那一块所需的机位。all 是全景，要给标题让位；found 是搜索结果，手机上搜索栏此时在标题下面 */
export function frameStars(ids: readonly number[], aspect: number, view: 'all' | 'group' | 'found'): Pose {
  const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9];
  for (const i of ids) STARS[i]!.at.forEach((v, k) => { lo[k] = Math.min(lo[k]!, v); hi[k] = Math.max(hi[k]!, v); });
  // 星图可用的半宽、半高：桌面右侧留给索引，手机下半屏留给索引
  const all = view === 'all', tall = aspect < 1;
  const [hw, hh] = tall ? [aspect * (all ? 0.42 : 0.33), all ? 0.13 : 0.095] : [aspect * (all ? 0.29 : 0.2), all ? 0.33 : 0.27];
  const at = lo.map((v, k) => (v + hi[k]!) / 2) as V3;
  const need = focalOf(aspect) * Math.max((hi[0] - lo[0]) / 2 / hw, (hi[1] - lo[1]) / 2 / hh) + (hi[2] - lo[2]) * 0.3;
  return {
    at, dist: Math.max(need, tall ? 6 : 5), yaw: clamp(at[0] * -0.035, -0.2, 0.2), pitch: clamp(at[1] * 0.02, -0.1, 0.1),
    shift: tall ? [0, { all: 0, group: 0.165, found: 0.1 }[view]] : [-0.17 * aspect, all ? -0.045 : 0],
  };
}

export const LINKS = 48, LAMPS = 6;
export interface Sky {
  pose: Pose;
  /** 每颗星：亮度（1 为平常）与暖度 */
  lit: readonly number[]; heat: readonly number[];
  /** 要画的连线：从 a 画向 b，grow 是已经画出的比例 */
  links: Iterable<{ a: number; b: number; glow: number; grow: number; heat: number }>;
  /** 整片星云的底光；没有匹配时近乎熄灭 */
  gas: number;
  /** 主角星与它的隆重程度 */
  hero: number; bloom: number;
  /** 0 在章内，1 已退向深夜 */
  leave: number;
}

function lensOf(p: number, aspect: number, s: Sky): Lens {
  const { at, dist, yaw, pitch, shift } = s.pose, y = yaw + (0.5 - p) * 0.16, a = pitch - s.leave * 0.1, d = dist * (1 + 0.5 * s.leave);
  return {
    pos: [at[0] + d * Math.cos(a) * Math.sin(y), at[1] + d * Math.sin(a), at[2] + d * Math.cos(a) * Math.cos(y)],
    yaw: y, pitch: -a, roll: 0.05 * Math.sin(p * 5), focal: focalOf(aspect), shift,
  };
}

const stars = new Float32Array(STARS.length * 4), links = new Float32Array(LINKS * 4), glows = new Float32Array(LINKS * 4), lamps = new Float32Array(LAMPS * 4), warmth = new Float32Array(LAMPS * 4);
const cores = new Float32Array(FIGURES.flatMap(f => [...f.at, f.hollow ?? 1]));
export function shot(p: number, aspect: number, s: Sky): Shot {
  const lens = lensOf(p, aspect, s), view = { w: aspect, h: 1 };
  const spot = STARS.map(({ at }) => toScreen(lens, view, at));
  STARS.forEach((star, i) => {
    const o = spot[i], k = i * 4;
    // 透视只轻微影响亮度：星的亮度主要讲「是不是它」
    const near = o ? clamp((o.scale * 7) / lens.focal, 0.45, 2.2) : 0;
    stars[k] = o ? o.x - aspect / 2 : 9; stars[k + 1] = o ? 0.5 - o.y : 9;
    stars[k + 2] = near * star.size * s.lit[i]! * (1 - 0.75 * s.leave); stars[k + 3] = s.heat[i]!;
  });
  let n = 0;
  for (const l of s.links) {
    const a = spot[l.a], b = spot[l.b];
    if (n === LINKS || l.glow < 0.01 || !a || !b) continue;
    links.set([a.x - aspect / 2, 0.5 - a.y, mix(a.x, b.x, l.grow) - aspect / 2, 0.5 - mix(a.y, b.y, l.grow)], n * 4);
    glows.set([l.glow * (1 - s.leave), l.heat, 0, 0], n * 4);
    n++;
  }
  // 六盏灯：每片星座照亮自己周围的气体，灯心落在亮着的星之间
  for (let g = 0; g < LAMPS; g++) {
    let x = 0, y = 0, z = 0, w = 1e-4, sum = 0, warm = 0, count = 0;
    STARS.forEach((star, i) => {
      if (star.group !== g) return;
      const e = s.lit[i]! * s.lit[i]!;
      x += star.at[0] * e; y += star.at[1] * e; z += star.at[2] * e; w += e; warm += s.heat[i]! * e; sum += e; count++;
    });
    lamps.set([x / w, y / w, z / w, (Math.sqrt(sum / count) + (g === STARS[s.hero]!.group ? s.bloom * 0.6 : 0)) * (1 - 0.9 * s.leave)], g * 4);
    warmth.set([warm / w, 0, 0, 0], g * 4);
  }
  const h = spot[s.hero];
  return {
    realm: 'atlas', lens,
    values: {
      stars, links, glows, lamps, warmth, cores, linkCount: { int: n }, tall: aspect < 1 ? 1 : 0, gas: s.gas * (1 - 0.86 * s.leave),
      hero: h && s.bloom > 0.01 ? [h.x - aspect / 2, 0.5 - h.y, 0.36 * h.scale * s.bloom, s.bloom] : [9, 9, 0, 0],
    },
  };
}

export const post = (_p: number): Partial<Post> => ({ bloom: 0.2, vignette: 0.3 });
