import type { Lens, Post, Shot } from '../engine';
import type { Vec3 } from '../state';

/** 五条吊臂离地的高度（米），自上而下 */
export const ARMS = [75, 61.5, 48, 34.5, 21] as const;
export const ROCKET = { base: 8.5, top: 89, r: 4.1 } as const;
const HINGE = 9.5, MOON = 0.185;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (a: number, b: number, p: number) => { const x = clamp((p - a) / (b - a)); return x * x * x * (x * (6 * x - 15) + 10); };

/** 停留构图：视线水平，靠移轴把火箭放到画面指定处，所以箭体与塔始终笔直 */
function dwell(aspect: number, drift: number) {
  const tall = aspect < 1, z = 128 - 5 * drift, focal = tall ? 0.56 : Math.min(1.07, 0.69 * aspect);
  const x = -20 + 5 * drift, y = 2.6;
  const sx = tall ? -0.02 : Math.min(0.225 * aspect, 0.42), horizon = tall ? -0.2 : -0.385;
  return { pos: [x, y, z] as Vec3, focal, shift: [sx + (x * focal) / z, horizon] as [number, number] };
}

/** 0→0.42 从箭体脚下仰望着退开；0.42→0.72 停留；之后抬头看向星空。lift 是跟着火箭抬头的程度 */
export function shot(p: number, aspect: number, lift: number): Shot {
  const back = ease(0.06, 0.42, p), leave = ease(0.7, 1, p), d = dwell(aspect, clamp((p - 0.36) / 0.4));
  const lens: Lens = {
    pos: [mix(-15, d.pos[0], back), mix(1.4, d.pos[1], back), mix(34, d.pos[2], back)],
    pitch: 0.78 * (1 - back) + 0.26 * lift + 0.85 * leave, roll: -0.07 * (1 - back) ** 2,
    yaw: -0.16 * (1 - back), focal: mix(0.8 * d.focal, d.focal, back),
    shift: [mix(0.1, d.shift[0], back), mix(-0.12, d.shift[1], back)],
  };
  // 月亮在无穷远：按停留构图的中点钉住方向，火箭与它在那里拼成品牌标
  const m = dwell(aspect, 0.5), r = aspect < 1 ? 0.1 : MOON, k = r / 12, sx = m.shift[0] - (m.pos[0] * m.focal) / m.pos[2];
  const at = [(sx - 8.6 * k - m.shift[0]) / m.focal, ((aspect < 1 ? 0.05 : 0.13) - m.shift[1]) / m.focal, -1], l = Math.hypot(...at);
  return { realm: 'pad', lens, values: { moon: [at[0]! / l, at[1]! / l, -1 / l, r / m.focal / l], ball: aspect < 1 ? [-20, 2.6, 48, 2.6] : [-27, 2.6, 52, 2.6] } };
}
export const post = (p: number): Partial<Post> => ({ bloom: 0.2, exposure: mix(1.35, 1.12, ease(0, 0.3, p)), vignette: 0.3 });

/** 吊臂末端：open 0 贴着箭体，1 摆开 */
export const swing = (open: number): number => 1.72 * open;
export const tip = (i: number, open: number): Vec3 => { const a = swing(open); return [HINGE - 5.4 * Math.cos(a), ARMS[i]!, 1.6 + 5.4 * Math.sin(a)]; };
/** 名牌贴在塔的外侧 */
export const label = (i: number): Vec3 => [17.4, ARMS[i]!, 3.5];
