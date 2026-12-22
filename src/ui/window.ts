/** 让碑与一个 DOM 窗口逐像素重合：窗口在哪里，碑就在哪里；开合时窗口由碑的边缘裁出来。 */
import type { View, World } from '../world/state';

const DEPTH = 8;
export interface Opening { /** 0 = 一道竖线，1 = 整扇窗 */ open: number; on: number; screen: number; glow: World['slab']['glow'] }

export function bindSlab(w: World, v: View, el: HTMLElement, o: Opening): World {
  const r = el.getBoundingClientRect();
  const slit = Math.min(18, r.width);
  const width = slit + (r.width - slit) * o.open;
  const side = (r.width - width) / 2;
  el.style.clipPath = o.open >= 0.999 ? '' : `inset(0 ${side.toFixed(1)}px round 12px)`;
  if (o.on <= 0.001 || r.bottom < -v.h * 0.2 || r.top > v.h * 1.2) return w;
  const k = w.focal / DEPTH;
  const hd = 0.05;
  return {
    ...w,
    slab: {
      x: w.cam[0] + (r.left + r.width / 2 - v.w / 2) / v.h / k,
      y: w.cam[1] + (0.5 - (r.top + r.height / 2) / v.h - w.horizon) / k,
      z: w.cam[2] - DEPTH - hd,
      hw: width / 2 / v.h / k, hh: r.height / 2 / v.h / k, hd,
      radius: 12 / v.h / k, on: o.on, screen: o.screen, seam: 0, glow: o.glow,
    },
  };
}
