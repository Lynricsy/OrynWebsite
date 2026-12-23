import type { Lens, Post, Shot } from '../engine';
import type { Vec3 } from '../state';

/** 一跨长多少米；桥面在 y = 0，近岸 x = 0 */
export const SPAN = 64;
/** 线程的机器：桥头等候的位置、半径、过桥后停下的位置 */
export const BALL = { wait: -15, r: 5, across: 5 * SPAN + 22 } as const;
/** 岔桥从第二座墩分出去：朝哪、爬多陡、伸多远 */
const FORK = { x: 2 * SPAN, dir: [0.86, -0.51], climb: 0.42, reach: 166 } as const;
const YAW = -0.6, STAND = { x: -60, y: 45, z: 260 } as const;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (a: number, b: number, p: number) => { const x = clamp((p - a) / (b - a)); return x * x * x * (x * (6 * x - 15) + 10); };

/** 停留构图：让桥头与对岸落在画面指定的两处，其余由焦距与移轴解出来，任何比例的屏幕都看得到整座桥。
    矮的手机（9:16 上下）面板占得多，桥要再抬高一些 */
function dwell(aspect: number): { focal: number; shift: [number, number] } {
  const tall = aspect < 1, at = (x: number) => Math.tan(Math.atan2(x - STAND.x, STAND.z) + YAW);
  const near = at(BALL.wait), far = at(BALL.across + 4), from = tall ? 0.1 : 0.4, to = tall ? 0.97 : 0.975;
  const focal = Math.min(1.35, ((to - from) * aspect) / (far - near));
  return { focal, shift: [(to - 0.5) * aspect - focal * far, tall ? 0.2 + 0.045 * clamp(1 - Math.abs(aspect - 0.5625) * 10) : 0.13] };
}
/** 0→0.31 从云里升上来；停住；0.66 之后沉回云里，下面就是测试竖井 */
export function shot(p: number, aspect: number): Shot {
  const rise = ease(0, 0.31, p), sink = ease(0.66, 0.96, p), drift = clamp((p - 0.2) / 0.6), d = dwell(aspect);
  const lens: Lens = {
    pos: [STAND.x + mix(-30, 0, rise) + 7 * (drift - 0.5) + 60 * sink, mix(-46, STAND.y, rise) - 92 * sink, STAND.z - 50 * (1 - rise) - 60 * sink],
    yaw: YAW, focal: d.focal, shift: d.shift, pitch: 0.1 * (1 - rise) - 0.12 * sink,
  };
  return { realm: 'bridge', lens, values: {} };
}
export const post = (day: number): Partial<Post> => ({ bloom: 0.18, vignette: 0.32, exposure: mix(1.04, 0.88, day) });

/** 每一跨的名牌：桥面上方，两座塔之间 */
export const crown = (i: number): Vec3 => [(i + 0.5) * SPAN, 21, 0];
/** 岔桥上离墩 d 米的一点 */
export const fork = (d: number): Vec3 => [FORK.x + FORK.dir[0] * d, FORK.climb * d + 4, FORK.dir[1] * d];
export const FORK_END = FORK.reach;
