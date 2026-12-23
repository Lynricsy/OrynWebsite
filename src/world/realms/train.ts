import { rotation, type Lens, type Post, type Shot, type Values } from '../engine';
import { groundAt, rayAt } from '../lens';
import type { Vec3, View } from '../state';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * t * (t * (t * 6 - 15) + 10); };

export const SEA = 18;
/** 手机半宽、半高（米），与着色器里的 PH 一致。它离镜头的距离固定，版面要它多大就整体放大几倍，窗与台面才不会跟着变形 */
const BODY = [0.03575, 0.0745] as const;
/** 屏幕四周的黑边 */
const BEZEL = 0.003;
const WALL = -0.33, GLASS = -0.4;
const REACH = 0.3, FAR = 2600;

export interface Pose { at: Vec3; right: Vec3; up: Vec3; face: Vec3 }
/** 停稳时的版面反推出来的一切位置；只跟视口大小有关 */
export interface Site {
  /** 屏幕那块 DOM 的布局尺寸（像素） */
  w: number; h: number; /** 其中露在画面里的那一段有多高 */ seen: number; size: number;
  rest: Pose; held: Pose;
  values: Values; mono: Vec3; boats: Vec3[];
}

function stay(aspect: number): Lens & { shift: [number, number] } {
  return aspect < 1 ? { pos: [0, 0, 0], yaw: 0.14, focal: 1.2, shift: [0, 0.095] } : { pos: [0, 0, 0], yaw: 0.34, focal: 1.22, shift: [0, -0.035] };
}

const norm = (a: Vec3): Vec3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function stand(at: Vec3, turn: number, lean: number): Pose {
  const face = norm([Math.sin(turn), Math.tan(lean), Math.cos(turn)]), right = norm(cross([0, 1, 0], face));
  return { at, right, up: cross(face, right), face };
}
export function between(a: Pose, b: Pose, t: number): Pose {
  const m = (p: Vec3, q: Vec3): Vec3 => [mix(p[0], q[0], t), mix(p[1], q[1], t), mix(p[2], q[2], t)];
  const face = norm(m(a.face, b.face)), right = norm(cross(m(a.up, b.up), face));
  return { at: m(a.at, b.at), right, up: cross(face, right), face };
}

/** 手机多大、摆在哪由版面定：横屏在右侧立在台面上，竖屏占下半屏、下沿伸出画面 */
export function survey(v: View): Site {
  const tall = v.w < v.h, l = stay(v.w / v.h);
  const w = tall ? Math.min(v.w - 28, 400) : Math.min(344, Math.max(286, 0.36 * v.h)), h = w * BODY[1] / BODY[0];
  const top = tall ? 0.505 * v.h : Math.max(84, 0.46 * (v.h - h));
  const cx = tall ? v.w / 2 : v.w - Math.max(0.052 * v.w, 20) - w * 0.62;
  const place = (x: number, y: number, size: number): Vec3 => {
    const { dir } = rayAt(l, v, x, y), axis = rayAt(l, v, v.w / 2 + l.shift[0] * v.h, v.h / 2 - l.shift[1] * v.h).dir;
    const t = REACH * w / size / (dir[0] * axis[0] + dir[1] * axis[1] + dir[2] * axis[2]);
    return [dir[0] * t, dir[1] * t, dir[2] * t];
  };
  const size = REACH * w / (l.focal * v.h * BODY[0] * 2);
  const at = place(cx, top + h / 2, w), toEye = Math.atan2(-at[0], -at[2]);
  const rest = stand(at, tall ? toEye : toEye * 0.4 + 0.10, tall ? 0.05 : 0.13);
  const big = tall ? 1 : 1.04;
  const held = stand(place(cx - (tall ? 0 : 14), top + h / 2 - (tall ? 0.02 * v.h : 0), w * big), l.yaw! * 0.8 + toEye * 0.2, 0.02);
  const foot = at[1] - size * (BODY[1] * rest.up[1] + 0.004 * rest.face[1]);

  const ray = rayAt(l, v, v.w * (tall ? 0.8 : 0.5), v.h * (0.5 - l.shift[1])).dir, flat = Math.hypot(ray[0], ray[2]);
  const mono: Vec3 = [ray[0] / flat * FAR, -SEA, ray[2] / flat * FAR];
  const depth = FAR * Math.cos(Math.atan2(-ray[0], -ray[2]) - l.yaw!), unit = depth / l.focal;
  const height = (tall ? 0.225 : 0.41) * unit, half = height * 0.066;
  const face = Math.atan2(-mono[0], -mono[2]) + (tall ? 0.42 : 0.3);
  const spots: [number, number][] = tall
    ? [[0.13, 0.448], [0.34, 0.425], [0.52, 0.47], [0.65, 0.433]]
    : [[0.405, 0.605], [0.315, 0.665], [0.60, 0.585], [0.575, 0.68]];
  const boats = spots.map(([x, y]): Vec3 => { const g = groundAt(l, v, x * v.w, y * v.h, -SEA) ?? [0, -500]; return [g[0], 4.6 - SEA, g[1]]; });

  /** 屏幕上一点落在车窗内壁那个平面上的哪里 */
  const on = (x: number, y: number, z: number): [number, number] => { const { dir } = rayAt(l, v, x, y), t = z / dir[2]; return [dir[0] * t, dir[1] * t]; };
  const x1 = on(v.w * (tall ? 1.07 : 0.985), v.h * 0.5, WALL)[0], x0 = on(v.w * (tall ? -0.15 : -0.3), v.h * 0.5, WALL)[0], y1 = on(v.w * 0.5, v.h * 0.012, WALL)[1];
  const [mx, my] = on(v.w * (tall ? 0.72 : 0.42), v.h * (tall ? 0.36 : 0.5), GLASS), mm = -GLASS / l.focal;
  return {
    w: w * (1 - BEZEL / BODY[0]), h: h * (1 - BEZEL / BODY[1]), seen: Math.min(h * (1 - BEZEL / BODY[1]), (v.h - top) * 0.95 - 6), size, rest, held, mono, boats,
    values: {
      mono: [mono[0], mono[2], half, height], face: [Math.cos(face), Math.sin(face)],
      car: [foot, WALL, GLASS, 0.055], port: [x0, x1, foot + 0.003, y1],
      clear: [mx, my, (tall ? 0.24 : 0.50) * mm, (tall ? 0.30 : 0.46) * mm],
    },
  };
}

/** 0→0.24 从车厢里坐近窗边；0.26→0.6 停在这里，正文与操作都在这一段；之后穿过车窗掠过海面，天亮起来 */
export function shot(p: number, aspect: number, site: Site): Shot {
  const l = stay(aspect), come = 1 - ease(-0.1, 0.26, p), out = ease(0.6, 0.76, p), fly = Math.max(0, (p - 0.66) / 0.34) ** 2.4, sway = (p - 0.42) * (1 - out);
  const aim = Math.atan2(-site.mono[0], -site.mono[2]);
  const pos: Vec3 = [
    0.10 * come + 0.016 * sway - 0.10 * out + site.mono[0] * 0.42 * fly,
    0.05 * come + 0.05 * out + 46 * fly,
    0.24 * come - 0.02 * sway - 0.62 * out + site.mono[2] * 0.42 * fly,
  ];
  return {
    realm: 'train',
    lens: {
      pos, focal: l.focal, yaw: mix(l.yaw! + 0.10 * come + 0.03 * sway, aim, out), pitch: -0.05 * come, roll: 0.012 * come,
      shift: [0, mix(l.shift[1], -0.12, out)],
    },
    values: { ...site.values },
  };
}
export const dawn = (p: number): number => ease(0.6, 0.98, p);
export const post = (p: number): Partial<Post> => ({ bloom: 0.17, exposure: mix(1.35, 1.15, ease(0, 0.24, p)) * (1 - 0.1 * dawn(p)), vignette: 0.3 * (1 - 0.6 * dawn(p)) });

/** 屏幕上一点落在玻璃的哪里 */
export function glassAt(l: Lens, v: View, x: number, y: number): [number, number] | null {
  const { from, dir } = rayAt(l, v, x, y), t = (GLASS - from[2]) / dir[2];
  return t > 0 && dir[2] < 0 ? [from[0] + dir[0] * t, from[1] + dir[1] * t] : null;
}

/** 把 w×h 的屏幕版面变换到手机屏上；(ox, oy) 是元素此刻的布局原点。手机到了镜头背后时返回 null */
export function onScreen(q: Pose, s: Site, l: Lens, v: View, ox: number, oy: number): string | null {
  const m = rotation(l), [sx, sy] = l.shift ?? [0, 0], f = l.focal * v.h, hw = s.size * (BODY[0] - BEZEL), hh = s.size * (BODY[1] - BEZEL);
  const at = (x: number, y: number) => {
    const a = (x / s.w * 2 - 1) * hw, b = (1 - y / s.h * 2) * hh;
    const d = [0, 1, 2].map(i => q.at[i]! + q.right[i]! * a + q.up[i]! * b + q.face[i]! * 0.004 * s.size - l.pos[i]!);
    const along = (i: number) => m[i]! * d[0]! + m[i + 1]! * d[1]! + m[i + 2]! * d[2]!, w = -along(6);
    return [(v.w / 2 + sx * v.h - ox) * w + f * along(0), (v.h / 2 - sy * v.h - oy) * w - f * along(3), w] as const;
  };
  if ([at(0, 0), at(s.w, 0), at(0, s.h), at(s.w, s.h)].some(c => c[2] < 0.05)) return null;
  const o = at(0, 0), a = at(1, 0), b = at(0, 1), n = (i: 0 | 1 | 2, c: typeof o) => ((c[i] - o[i]) / o[2]).toFixed(7);
  return `matrix3d(${n(0, a)},${n(1, a)},0,${n(2, a)},${n(0, b)},${n(1, b)},0,${n(2, b)},0,0,1,0,${(o[0] / o[2]).toFixed(3)},${(o[1] / o[2]).toFixed(3)},0,1)`;
}
