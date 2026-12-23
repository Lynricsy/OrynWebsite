import { rotation, type Lens, type Post, type Shot } from '../engine';
import { groundAt, toScreen } from '../lens';
import type { View } from '../state';

/** 桌面高度、桌子半径、入座半径、离席时站的半径（米）。前两个与着色器里的 TOP、TABLE 是同一份 */
export const TOP = 6, TABLE = 17, SEAT = 24.5, AWAY = 40.5;
/** 墙上每一拱占的角度：离席的站进拱里 */
export const BAY = Math.PI / 14;
/** 桌沿上的你，与着色器里的 YOU 是同一处 */
export const YOU = [10.4, 11.7] as const;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (a: number, b: number, p: number) => { const x = clamp((p - a) / (b - a)); return x * x * x * (x * (6 * x - 15) + 10); };

/**
 * 0→0.27 从穹顶天窗摇下来，落到圆桌；0.27→0.7 停留，极慢地推近；0.72→1 退高。
 * focus 是说话那位所在的方向（-1..1），镜头朝它偏一点；竖屏窄，偏得多些，边上的那位才完整。
 */
export function shot(p: number, aspect: number, focus: number): Shot {
  const tall = aspect < 1, down = 1 - (1 - clamp(p / 0.27)) ** 3, dwell = clamp((p - 0.2) / 0.52), leave = ease(0.68, 1.06, p);
  const pitch = mix(0.62, tall ? -0.55 : -0.24, down) - 0.10 * leave;
  const y = mix(mix(9, tall ? 45 : 26, down), 40, leave), z = mix(mix(44, tall ? 54 : 37, down) - 2 * dwell, 46, leave);
  return {
    realm: 'stage',
    lens: {
      pos: [(tall ? 2.6 : 1.6) * focus, y, z], yaw: (tall ? -0.045 : -0.035) * focus, pitch, roll: 0.05 * (1 - down) ** 2,
      focal: tall ? 1.72 * aspect : Math.min(0.98, 0.66 * aspect),
      shift: tall ? [0, 0.012 + 0.22 * Math.max(0, aspect - 0.47)] : [Math.min(0.17 * aspect, 0.32), 0],
    },
    values: {},
  };
}
export const post = (p: number): Partial<Post> => ({ bloom: 0.2, exposure: mix(0.9, 1.25, ease(0, 0.25, p)), vignette: 0.4 });

/** 屏幕上一点碰到哪一尊：每尊当成从脚到头顶的一根粗柱，近的优先，桌面挡在它们前面。bots 是每尊脚下的 x、z */
export function botAt(l: Lens, v: View, x: number, y: number, bots: readonly (readonly [number, number])[]): number | null {
  const table = groundAt(l, v, x, y, TOP);
  if (table && Math.hypot(...table) < TABLE) return null;
  let best: number | null = null, depth = 0;
  bots.forEach(([bx, bz], i) => {
    const foot = toScreen(l, v, [bx, 1, bz]), head = toScreen(l, v, [bx, 24, bz]);
    if (!foot || !head || foot.scale < depth) return;
    const t = clamp(((x - foot.x) * (head.x - foot.x) + (y - foot.y) * (head.y - foot.y)) / ((head.x - foot.x) ** 2 + (head.y - foot.y) ** 2));
    if (Math.hypot(x - mix(foot.x, head.x, t), y - mix(foot.y, head.y, t)) < mix(6, 3.8, t) * mix(foot.scale, head.scale, t)) { best = i; depth = foot.scale; }
  });
  return best;
}

/** 把一块平放在桌面上的 DOM 贴进透视里：左上角在 (x, z)，每个 CSS 像素宽 a 米、深 b 米 */
export function onTable(l: Lens, v: View, x: number, z: number, a: number, b: number): string {
  const m = rotation(l), [sx, sy] = l.shift ?? [0, 0];
  const project = (dx: number, dy: number, dz: number): string => {
    const along = (i: number) => m[i]! * dx + m[i + 1]! * dy + m[i + 2]! * dz, depth = -along(6);
    return [(along(0) * l.focal + sx * depth) * v.h + (v.w / 2) * depth, (v.h / 2) * depth - (along(3) * l.focal + sy * depth) * v.h, 0, depth].map(n => n.toFixed(7)).join();
  };
  return `matrix3d(${project(a, 0, 0)},${project(0, 0, b)},0,0,1,0,${project(x - l.pos[0], TOP - l.pos[1], z - l.pos[2])})`;
}
