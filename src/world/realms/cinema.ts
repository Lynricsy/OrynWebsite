import type { Lens, Post, Shot } from '../engine';
import type { Vec3 } from '../state';

/** 草地上的人与车的上限，与着色器里的数组一致 */
export const FOLK = 30, CARS = 4;

/** 银幕：立在 z = 0，正对 +z。hw / hh 是半宽、半高，cy 是中心离地的高度（米） */
export interface Sheet { hw: number; hh: number; cy: number }
const WIDE: Sheet = { hw: 20, hh: 12.6, cy: 19.4 }, TALL: Sheet = { hw: 15, hh: 10.2, cy: 14 };
export const sheet = (aspect: number): Sheet => (aspect < 1 ? TALL : WIDE);
/** 银幕四角，左上起顺时针 */
export const corners = ({ hw, hh, cy }: Sheet): Vec3[] => [[-hw, cy + hh, 0], [hw, cy + hh, 0], [hw, cy - hh, 0], [-hw, cy - hh, 0]];

/** 你的车停在哪：放映机在车顶，光柱从这里出发 */
export const car = (aspect: number): [number, number] => (aspect < 1 ? [-4, 23] : [-15, 36.5]);

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (a: number, b: number, p: number) => { const x = clamp((p - a) / (b - a)); return x * x * x * (x * (6 * x - 15) + 10); };

/** 停留构图：视线水平、靠移轴摆放，银幕的竖边始终竖直。mid 是银幕中心在画面里的高度（屏高单位，画面正中为 0） */
function dwell(aspect: number, drift: number, mid: number): Lens {
  const tall = aspect < 1, s = sheet(aspect);
  const pos: Vec3 = tall ? [-7 + 2 * drift, 5, 66 - 2 * drift] : [-19 + 5 * drift, 4.4, 60 - 2 * drift];
  const yaw = tall ? -0.06 : -0.16;
  const width = tall ? 0.93 * aspect : Math.min(0.52 * aspect, 0.86), dx = -pos[0], dz = pos[2];
  const depth = dx * Math.sin(-yaw) + dz * Math.cos(yaw), focal = (width * depth) / (2 * s.hw * Math.cos(yaw));
  const side = (dx * Math.cos(yaw) - dz * Math.sin(-yaw)) / depth, rise = (s.cy - pos[1]) / depth;
  return { pos, yaw, focal, shift: [(tall ? 0 : Math.min(0.215 * aspect, 0.5 * aspect - 0.3)) - side * focal, mid - rise * focal] };
}
export function shot(p: number, aspect: number, mid: number): Shot {
  const back = ease(0, 0.27, p), leave = ease(0.76, 1, p), d = dwell(aspect, clamp((p - 0.2) / 0.55), mid), [cx, cz] = car(aspect);
  const lens: Lens = {
    pos: [mix(cx - 2.6, d.pos[0], back), mix(1.9, d.pos[1], back) + 5 * leave, mix(cz + 9, d.pos[2], back)],
    yaw: d.yaw!, pitch: 0.2 * (1 - back) + 0.34 * leave, roll: 0.03 * (1 - back),
    focal: mix(0.82 * d.focal, d.focal, back), shift: [d.shift![0] * back, mix(-0.12, d.shift![1], back)],
  };
  const s = sheet(aspect);
  return { realm: 'cinema', lens, values: { sheet: [s.hw, s.hh, s.cy], lamp: [cx + 0.42, 2.05, cz - 0.55] } };
}
/** light：网页换成浅色之后，眼睛要适应一下 */
export const post = (light: number): Partial<Post> => ({ bloom: mix(0.17, 0.13, light), exposure: mix(1.25, 1.08, light), vignette: 0.28 });
