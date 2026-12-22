/** 让殿堂里的屏幕与一个 DOM 窗口重合：窗口在哪里，屏幕就在哪里；开合时窗口由屏幕的边缘裁出来。 */
import type { Shot } from '../world/engine';
import { rotation } from '../world/engine';
import type { View } from '../world/state';
import { ramp } from './dom';

const DEPTH = 9;
/** 从一道竖线展开：进入视口下沿时是缝，走到中段时是窗 */
export const openBy = (r: DOMRect, v: View): number => ramp(1 - r.top / v.h, 0.12, 0.52);

export function bindPanel(s: Shot, v: View, el: HTMLElement, open: number, glow: readonly number[]): void {
  const r = el.getBoundingClientRect(), slit = Math.min(18, r.width), width = slit + (r.width - slit) * open;
  el.style.clipPath = open >= 0.999 ? '' : `inset(0 ${((r.width - width) / 2).toFixed(1)}px round 12px)`;
  const { pos, focal, shift } = s.lens, m = rotation(s.lens), k = focal / DEPTH, hd = 0.05;
  const x = ((r.left + r.width / 2 - v.w / 2) / v.h - (shift?.[0] ?? 0)) / k;
  const y = (0.5 - (r.top + r.height / 2) / v.h - (shift?.[1] ?? 0)) / k, z = -DEPTH - hd;
  s.values['panelC'] = [0, 1, 2].map(i => pos[i]! + m[i]! * x + m[3 + i]! * y + m[6 + i]! * z);
  s.values['panelH'] = [width / 2 / v.h / k, r.height / 2 / v.h / k, hd];
  s.values['panelGlow'] = glow;
}
