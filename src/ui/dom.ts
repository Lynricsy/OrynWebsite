export const $ = <T extends HTMLElement>(sel: string, root: ParentNode = document): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`页面缺少 ${sel}`);
  return el;
};
export const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
export const ramp = (x: number, a: number, b: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const still = matchMedia('(prefers-reduced-motion: reduce)');

/** 临界阻尼弹簧：随时可改目标，速度连续，所以打断动画不会跳 */
export class Spring {
  v = 0;
  constructor(public x: number, public to = x, private readonly omega = 9) {}
  step(dt: number): number {
    if (still.matches) { this.v = 0; return (this.x = this.to); }
    const w = this.omega, d = this.x - this.to, e = Math.exp(-w * dt), t = (this.v + w * d) * dt;
    this.v = (this.v - w * t) * e;
    return (this.x = this.to + (d + t) * e);
  }
}

/** 一章的滚动信息，由主循环写入 */
export interface Frame { p: number; /** 视口可见程度 0..1 */ seen: number; dt: number; now: number }
