import type { Post, Shot } from '../engine';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 两端速度与加速度都为 0 */
const ease = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * t * (t * (t * 6 - 15) + 10); };

const HALF = 9, DEEP = 9, SETTLE = 0.6, HIT = 0.45;

/** 沙暴撞碑：远处正对尘墙 → 贴水推近、绕到分界面上 → 停稳，左狂右静。 */
export function shot(p: number, aspect: number): Shot {
  const tall = aspect < 1;
  // 终点构图全部用屏高单位反推：碑宽、碑顶、地平线
  const focal = tall ? 1.35 : 1, eye = 3;
  const width = (tall ? 0.14 : 0.09) * aspect, topY = 0.075, horizonY = tall ? 0.8 : 0.77;
  const near = 2 * HALF * focal / width;
  const height = eye + (horizonY - topY) * near / focal;

  const e = ease(0, SETTLE, p);
  const a = mix(1.02, 0, e);
  const r = Math.exp(mix(Math.log(tall ? 1250 : 950), Math.log(near + DEEP), e));
  const look = mix(tall ? 0.02 : -0.2, 0, ease(0, 0.5, p));
  const surge = Math.pow(ease(-0.25, HIT + 0.1, p), 2);
  const splash = ease(HIT - 0.15, HIT - 0.03, p) * (1 - ease(HIT + 0.02, SETTLE, p));

  const sun = [0.74, 0.15, -0.66], l = Math.hypot(sun[0]!, sun[1]!, sun[2]!);
  return {
    realm: 'storm',
    lens: {
      pos: [r * Math.sin(a), mix(9, eye, e), r * Math.cos(a)],
      yaw: a + look,
      pitch: 0.12 * Math.sin(Math.PI * ease(0.08, SETTLE, p)),
      roll: -0.035 * Math.sin(Math.PI * ease(0, SETTLE, p)),
      focal: mix(tall ? 1.05 : 1.15, focal, e),
      shift: [0, 0.5 - mix(0.86, horizonY, e)],
    },
    values: {
      pillarC: [0, height / 2, 0], pillarH: [HALF, height / 2, DEEP],
      sunDir: [sun[0]! / l, sun[1]! / l, sun[2]! / l],
      front: [mix(-340, 24, surge), 880, mix(0.1, 1, ease(0.15, SETTLE, p)), 430 * ease(HIT - 0.17, HIT + 0.09, p)],
      dim: ease(HIT + 0.02, SETTLE, p),
      wind: [ease(0.2, HIT, p), mix(0.3, 1, ease(HIT - 0.12, HIT + 0.03, p)), ease(0.05, HIT, p), splash],
    },
  };
}

export const post = (p: number): Partial<Post> => ({ bloom: 0.16 + 0.08 * ease(0.35, 0.55, p), vignette: 0.35 });
