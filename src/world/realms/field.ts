import type { Post, Shot } from '../engine';

type V3 = [number, number, number];
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** 主角球所在的格子：它是品牌标竖条里的一颗，最后会变成光标上的一粒光 */
const HERO: [number, number] = [33, 16];
const RADIUS = 0.27, CENTER = 0.29;

/**
 * 夜海上的机器阵列。以主角球为目标，镜头到目标的距离按指数增长：
 * 每一刻的缩放率相近，从一颗球到几万颗球的跨度才会全程都有失重感。
 */
export function shot(p: number, aspect: number): Shot {
  const wide = aspect >= 1;
  const u = 0.35 * p * (2 - p) + 0.65 * ss(0, 1, p);
  const d0 = wide ? 1.72 : 2.1, d1 = wide ? 150 : 272;
  const dist = d0 * Math.exp(Math.log(d1 / d0) * u);
  // 目标的平移与距离同尺度，画面上的横移速度因此始终温和
  const far = (dist - d0) / (d1 - d0);
  const target: V3 = [mix(HERO[0] + 0.5, 0, far), mix(CENTER, 0, far), mix(HERO[1] + 0.5, 0, far)];
  const rise = mix(-0.045, 0.2, ss(0, 0.5, p)) + 0.59 * ss(0.48, 1, p);
  const orbit = mix(0.22, -0.05, ss(0, 1, p)) + 0.3 * Math.sin(Math.PI * ss(0, 1, p));
  const pos: V3 = [
    target[0] + dist * Math.cos(rise) * Math.sin(orbit),
    target[1] + dist * Math.sin(rise),
    target[2] + dist * Math.cos(rise) * Math.cos(orbit),
  ];
  return {
    realm: 'field',
    lens: {
      pos, yaw: orbit, pitch: -rise, roll: 0.07 * Math.sin(Math.PI * ss(0.15, 0.95, p)),
      focal: mix(1.15, 1.2, p),
      shift: wide ? [mix(0.27, 0.12, ss(0.05, 1, p)), mix(-0.04, -0.085, p)] : [mix(0, -0.012, p), mix(-0.13, -0.1, p)],
    },
    values: { hero: HERO, reveal: ss(0.55, 0.97, p), veil: [0.62 * ss(0.4, 0.62, p) - 0.27 * ss(0.8, 1, p), wide ? 0 : 1], ball: [RADIUS, CENTER] },
  };
}

export const post = (p: number): Partial<Post> => ({ bloom: mix(0.2, 0.3, ss(0.5, 1, p)), exposure: 1, vignette: 0.3 });
