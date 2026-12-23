import type { Lens, Post, Shot } from '../engine';
import type { Vec3 } from '../state';

/** 着色器里 uMem 的长度，也是一片海最多能放的记忆条数 */
export const CAP = 12;
/** 两个项目的礁相隔多远（米） */
export const APART = 900;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ramp = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const ease = (a: number, b: number, p: number) => { const x = clamp((p - a) / (b - a)); return x * x * x * (x * (6 * x - 15) + 10); };

/** 到底的那一刻；之后镜头只是很慢地往前漂 */
export const LANDED = 0.5;

/** 0→0.2 停在海面下看天光（此时标题刚就位）；0.2→0.5 沉到礁谷上方；0.5→0.78 停留；之后贴着礁往里去。sea 是 0..1 的横渡进度 */
export function shot(p: number, aspect: number, sea: number): Shot {
  const tall = aspect < 1, down = ease(0.14, LANDED, p), dwell = clamp((p - LANDED) / 0.28), leave = ease(0.74, 1.05, p);
  const floor = tall ? 27 : 20.5;
  const look = mix(0.6, -0.5, ramp(0.05, 0.6, down)), rest = tall ? 0 : 0.045;
  return {
    realm: 'abyss',
    lens: {
      pos: [sea * APART + mix(-26, 0, down), mix(400, floor, down) - 1.5 * dwell - 3 * leave, mix(70, tall ? 38 : 30, down) - 5 * dwell - 26 * leave],
      yaw: mix(0.1, tall ? -0.2 : 0.04, down), pitch: mix(look, rest, ramp(0.6, 1, down)) + 0.05 * leave, roll: 0.05 * (1 - down) * down * 4,
      focal: tall ? 0.9 : Math.min(1.3, 0.8 * aspect),
      // 竖屏下半截是控件，海底抬到它上面
      shift: [0, tall ? 0.17 * down : 0],
    },
    values: { murk: Math.sin(Math.PI * clamp(sea)) },
  };
}
export const post = (p: number): Partial<Post> => ({ bloom: 0.2, exposure: mix(1.15, 1.45, ease(0.1, LANDED, p)), vignette: 0.4, grain: 0.02 });

/* ---------- 与 abyss.frag 里的 h22 / reef / tubeAt / member 是同一套数，改一处要改两处 ---------- */
const f = Math.fround, fract = (x: number) => f(x - Math.floor(x));
function h22(x: number, y: number): [number, number] {
  let a = fract(f(x * f(0.1031))), b = fract(f(y * f(0.103))), c = fract(f(x * f(0.0973)));
  const d = f(f(a * f(b + f(33.33))) + f(b * f(c + f(33.33))) + f(c * f(a + f(33.33))));
  a = f(a + d); b = f(b + d); c = f(c + d);
  return [fract(f(f(a + b) * c)), fract(f(f(a + c) * b))];
}
const PEAKS = [[40, -132, 27, 84], [92, -108, 26, 110], [-34, -128, 20, 58], [-78, -92, 24, 84], [-120, -190, 44, 110], [27, -11, 9, 34]] as const;
function reef(x: number, z: number): number {
  if (x >= 450) { x = 974 - x; z -= 6; }
  let h = 7 + 3 * Math.sin(x * 0.07 + 1) * Math.sin(z * 0.06) + 24 * ramp(46, 150, -z);
  h = mix(h, 6, ramp(-30, 6, z));
  for (const [px, pz, r, top] of PEAKS) h += top * Math.exp(-((x - px) ** 2 + (z - pz) ** 2) / (r * r));
  return h;
}
/** 离 (x, z) 最近的那一格里，粗管的管口在哪里 */
export function mouth(x: number, z: number): Vec3 {
  const cx = Math.floor(x / 9), cz = Math.floor(z / 9), [k, m] = h22(cx, cz), px = (cx + 0.5) * 9, pz = (cz + 0.5) * 9;
  const h = 1.5 + reef(px, pz) * (0.34 + 0.72 * k * k), ph = 6.28 * fract(f(k * 7 + m * 3));
  return [px + (k - 0.5) + 0.4 * Math.sin(h * 0.07 + ph), h + 0.5, pz + (m - 0.5) + 0.4 * Math.cos(h * 0.055 + ph * 1.7)];
}

/** 从管口到镜头前的路：先离开礁往上，再迎面过来。按距离的等比推进，靠近时大小不会突然暴涨 */
export function path(l: Lens, home: Vec3, near: Vec3, k: number): Vec3 {
  const d0 = Math.hypot(home[0] - l.pos[0], home[1] - l.pos[1], home[2] - l.pos[2]), d1 = Math.hypot(near[0] - l.pos[0], near[1] - l.pos[1], near[2] - l.pos[2]);
  const q = d1 / Math.max(d0, d1 + 1), t = (1 - q ** k) / (1 - q), sway = Math.sin(k * 6.3) * (1 - k) * k * 9;
  return [mix(home[0], near[0], t) + sway, mix(home[1], near[1], 1 - (1 - t) ** 1.8), mix(home[2], near[2], t)];
}
