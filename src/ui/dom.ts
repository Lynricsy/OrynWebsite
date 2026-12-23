import type { Post, Shot } from '../world/engine';
import type { View } from '../world/state';

export const $ = <T extends HTMLElement>(sel: string, root: ParentNode = document): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`页面缺少 ${sel}`);
  return el;
};
export const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const ramp = (x: number, a: number, b: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const still = matchMedia('(prefers-reduced-motion: reduce)');

/** 画面在静止时会降帧或停笔。凡是改了场景状态、或动画还在走，就叫醒它。 */
let stale = true;
export const poke = (): void => { stale = true; };
export const poked = (): boolean => { const s = stale; stale = false; return s; };

/** 临界阻尼弹簧：随时可改目标，速度连续，所以打断动画不会跳 */
export class Spring {
  v = 0;
  constructor(public x: number, public to = x, private readonly omega = 9) {}
  step(dt: number): number {
    if (still.matches) { this.v = 0; return (this.x = this.to); }
    const w = this.omega, d = this.x - this.to, e = Math.exp(-w * dt), t = (this.v + w * d) * dt;
    this.v = (this.v - w * t) * e;
    this.x = this.to + (d + t) * e;
    if (Math.abs(this.x - this.to) + Math.abs(this.v) * 0.05 > 1e-3) poke();
    return this.x;
  }
}

/** 场景里的字幕：进度落在 a..b 内时出现，同时极慢地推近 */
export function line(el: HTMLElement, p: number, a: number, b: number): void {
  el.style.opacity = (ramp(p, a, a + 0.07) * (1 - ramp(p, b - 0.07, b))).toFixed(3);
  el.style.transform = `scale(${(0.96 + 0.08 * clamp((p - a) / (b - a))).toFixed(4)})`;
}

/** 一章的滚动信息，由主循环写入 */
export interface Frame { p: number; /** 跟着画面弹簧走的进度，不截断：与场景同步的东西用它 */ lag: number; /** 视口可见程度 0..1 */ seen: number; dt: number; now: number }

/** 一章的内容与它的场景是同一个东西：状态放在这里，DOM 与画面都从它读 */
export interface Play {
  section: string;
  /** 每帧一次，不论在不在画面里 */
  frame?(f: Frame): void;
  shot(p: number, aspect: number): Shot;
  post(p: number): Partial<Post>;
  /** 画之前调用：让 DOM 贴住场景，或让场景贴住 DOM。seen 是转场中这个场景占的比重 */
  place?(s: Shot, v: View, seen: number): void;
}
