/** 镜头与屏幕互换：DOM 贴住场景里的物体、指针找到场景里的物体，都走这里。屏幕坐标一律是 CSS 像素。 */
import { rotation, type Lens } from './engine';
import type { Vec3, View } from './state';

export interface Spot { x: number; y: number; /** 1 个世界单位在这个深度上是多少像素 */ scale: number }

/** 世界坐标 → 屏幕；在镜头背后时返回 null */
export function toScreen(l: Lens, v: View, p: Vec3): Spot | null {
  const m = rotation(l), d = [p[0] - l.pos[0], p[1] - l.pos[1], p[2] - l.pos[2]] as const;
  const along = (i: number) => m[i]! * d[0] + m[i + 1]! * d[1] + m[i + 2]! * d[2];
  const depth = -along(6);
  if (depth < 1e-3) return null;
  const k = l.focal / depth, [sx, sy] = l.shift ?? [0, 0];
  return { x: v.w / 2 + (along(0) * k + sx) * v.h, y: v.h / 2 - (along(3) * k + sy) * v.h, scale: k * v.h };
}

/** 屏幕上一点发出的视线，方向已归一 */
export function rayAt(l: Lens, v: View, x: number, y: number): { from: Vec3; dir: Vec3 } {
  const m = rotation(l), [sx, sy] = l.shift ?? [0, 0];
  const a = ((x - v.w / 2) / v.h - sx) / l.focal, b = ((v.h / 2 - y) / v.h - sy) / l.focal;
  const d = [0, 1, 2].map(i => m[i]! * a + m[3 + i]! * b - m[6 + i]!), n = Math.hypot(...d);
  return { from: l.pos, dir: [d[0]! / n, d[1]! / n, d[2]! / n] };
}

/** 屏幕上一点落在水平面 y = height 的哪里；看不到那个面时返回 null */
export function groundAt(l: Lens, v: View, x: number, y: number, height = 0): [number, number] | null {
  const { from, dir } = rayAt(l, v, x, y), t = (height - from[1]) / dir[1];
  return t > 0 && t < 1e5 ? [from[0] + dir[0] * t, from[2] + dir[2] * t] : null;
}
