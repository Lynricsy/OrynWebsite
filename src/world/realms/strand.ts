import { rotation, type Lens, type Post, type Shot } from '../engine';
import type { Vec3, View } from '../state';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 两端速度与加速度都为 0 */
const ease = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * t * (t * (t * 6 - 15) + 10); };

/** 版面里的矩形：CSS 像素，以停稳时的视口左上角为原点 */
export interface Rect { x: number; y: number; w: number; h: number }
export interface Stone { box: Rect; depth: number; /** 正面底边中点 */ foot: Vec3; half: number; height: number; /** 碑顶往右每米降多少 */ slope: number }
export interface Site { stones: Stone[]; orb: Vec3; radius: number; walker: Vec3 }

const EYE = 22;       // 停稳时的镜头高度（米），场景里的一切大小由它定
const HOLD = 0.54;    // 此刻石碑与版面逐像素重合，字最清楚
const SLOPE = [-0.07, 0.05, -0.1];
export const LINKS = 3;
export const NODES = 20;

/** 停稳时的镜头：水平看出去，地平线用移轴摆放，所以石碑正面与屏幕平行 */
function rest(aspect: number): Lens & { shift: [number, number] } {
  return aspect < 1 ? { pos: [0, EYE, 0], focal: 1.3, shift: [0, 0.12] } : { pos: [0, EYE, 0], focal: 1.35, shift: [0, 0.05] };
}
/** 版面上的一点在深度 depth 处是世界里的哪里 */
function lift(l: Lens & { shift: [number, number] }, v: View, x: number, y: number, depth: number): Vec3 {
  return [((x - v.w / 2) / v.h - l.shift[0]) * depth / l.focal, EYE + ((v.h / 2 - y) / v.h - l.shift[1]) * depth / l.focal, -depth];
}

/** 石碑的大小与远近由版面反推：底边落在雪面上，所以底边越低离镜头越近 */
export function survey(v: View, slabs: Rect[], orb: Rect): Site {
  const l = rest(v.w / v.h);
  const stones = slabs.map((box, i): Stone => {
    const depth = l.focal * EYE / Math.max((box.y + box.h) / v.h - 0.5 + l.shift[1], 0.03), k = depth / (l.focal * v.h);
    return { box, depth, foot: lift(l, v, box.x + box.w / 2, box.y + box.h, depth), half: box.w / 2 * k, height: box.h * k, slope: SLOPE[i]! };
  });
  const far = v.w < v.h ? 175 : 235;
  // 人站在中间那块碑的左前方，正抬头看它；竖屏两侧没有空地，就站到碑前
  const [, web] = stones as [Stone, Stone, Stone], [side, ahead] = v.w < v.h ? [0.3, 9] : [1.13, 1.5];
  return { stones, walker: [web.foot[0] - web.half * side, 0, web.foot[2] + ahead], orb: lift(l, v, orb.x + orb.w / 2, orb.y + orb.h / 2, far), radius: orb.w / 2 * far / (l.focal * v.h) };
}
/** 石碑正面上的一点；坐标是版面像素 */
export function onStone(s: Stone, x: number, y: number): Vec3 {
  const k = s.half * 2 / s.box.w;
  return [s.foot[0] + (x - s.box.x - s.box.w / 2) * k, (s.box.y + s.box.h - y) * k + s.foot[1], s.foot[2]];
}

/** 把石碑正面的版面变换到此刻镜头里的位置。正面是平面，所以恰好是一个单应；(ox, oy) 是元素此刻的布局原点 */
export function facing(s: Stone, l: Lens, v: View, ox: number, oy: number): string {
  const m = rotation(l), [sx, sy] = l.shift ?? [0, 0], f = l.focal * v.h;
  const at = (x: number, y: number) => {
    const p = onStone(s, x, y), d = [p[0] - l.pos[0], p[1] - l.pos[1], p[2] - l.pos[2]] as const;
    const along = (i: number) => m[i]! * d[0] + m[i + 1]! * d[1] + m[i + 2]! * d[2], w = -along(6);
    return [(v.w / 2 + sx * v.h - ox) * w + f * along(0), (v.h / 2 - sy * v.h - oy) * w - f * along(3), w] as const;
  };
  const o = at(s.box.x, s.box.y), a = at(s.box.x + 1, s.box.y), b = at(s.box.x, s.box.y + 1);
  // 任何一角到了镜头背后，单应就失去意义
  if ([o, at(s.box.x + s.box.w, s.box.y), at(s.box.x, s.box.y + s.box.h), at(s.box.x + s.box.w, s.box.y + s.box.h)].some(q => q[2] < 1)) return 'scale(0)';
  const n = (i: 0 | 1 | 2, q: typeof o) => ((q[i] - o[i]) / o[2]).toFixed(7);
  return `matrix3d(${n(0, a)},${n(1, a)},0,${n(2, a)},${n(0, b)},${n(1, b)},0,${n(2, b)},0,0,1,0,${(o[0] / o[2]).toFixed(3)},${(o[1] / o[2]).toFixed(3)},0,1)`;
}

/** 0→0.3 穿云落到雪原上；0.3→0.6 停在三块碑前缓缓横移；之后越过碑顶，沿着线飞向 orb */
export function shot(p: number, aspect: number, site: Site): Shot {
  const l = rest(aspect), tall = aspect < 1;
  const down = 1 - ease(-0.12, 0.33, p), up = ease(0.58, 0.92, p), drift = (p - HOLD) * (1 - up);
  const pos: Vec3 = [
    mix((tall ? 8 : 24) * drift - (tall ? 14 : 54) * down, site.orb[0] + 2, up),
    mix(EYE - 6 * drift + 72 * down, site.orb[1] + 8, up) + 14 * Math.sin(Math.PI * up),
    mix(-11 * drift + 80 * down, site.orb[2] + site.radius * 5, up),
  ];
  return {
    realm: 'strand',
    lens: {
      pos, focal: l.focal,
      yaw: (tall ? 0.10 : 0.32) * drift - 0.24 * down,
      pitch: -0.30 * down - 0.05 * Math.sin(Math.PI * up),
      roll: -0.03 * down,
      shift: [0, mix(l.shift[1], 0, up)],
    },
    // 主峰立在 orb 身后，方位随版面走
    values: { peak: [site.orb[0] / -site.orb[2] * 4200 + (tall ? 120 : 900), tall ? 640 : 800] },
  };
}
export const post = (p: number): Partial<Post> => ({ bloom: 0.055, vignette: 0.14, exposure: 1 + 0.12 * (1 - ease(0, 0.3, p)) });
