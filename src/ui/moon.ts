/** 首屏与收场的日食：月亮可以拖开，光就从它让出的地方涌出来；复制部署指令时它自己让开一次。 */
import { resolveOrbs } from '../world/flat-shot';
import { project, type View, type World } from '../world/state';
import { $, Spring, clamp, mix, poke, ramp, still, type Frame } from './dom';
import { reach, type At, type Hand } from './reach';

export function mountMoon() {
  const x = new Spring(0, 0, 6), y = new Spring(0, 0, 6), hint = $('#moon-hint');
  let last: { x: number; y: number; r: number; sun: number } | null = null, held: At | null = null, used = false, show = 0;
  const on = (at: At): boolean => !!last && Math.hypot(at.x - last.x, at.y - last.y) < last.r;
  const hand: Hand = {
    over: at => !!at && on(at),
    grab: at => { if (!on(at)) return false; held = { x: at.x - x.x * last!.sun, y: at.y + y.x * last!.sun }; return true; },
    drag: at => {
      if (!last || !held) return;
      const dx = (at.x - held.x) / last.sun, dy = (held.y - at.y) / last.sun, k = Math.min(1, 1.7 / Math.max(Math.hypot(dx, dy), 1e-3));
      x.x = x.to = dx * k; y.x = y.to = dy * k; x.v = y.v = 0; used = true;
    },
    drop: () => { held = null; x.to = y.to = 0; },
  };
  reach('top', hand); reach('deploy', hand);
  document.addEventListener('oryn:copied', () => { x.to = 0.62; y.to = -0.5; show = still.matches ? 0 : 1.5; poke(); if (still.matches) setTimeout(() => { x.to = y.to = 0; poke(); }, 1500); });

  /** weight：日食此刻在画面里的程度 */
  return (w: World, v: View, f: Frame, weight: number, ready: boolean): World => {
    if (show > 0 && (show -= f.dt) <= 0) x.to = y.to = 0;
    x.step(f.dt); y.step(f.dt);
    if (weight <= 0 || w.moon.lock < 1) { last = null; hint.style.opacity = '0'; return w; }
    const away = Math.hypot(x.x, y.x) * weight, whole = clamp(away * 5);
    const out: World = { ...w,
      moon: { ...w.moon, x: w.moon.x + x.x * weight, y: w.moon.y + y.x * weight, cut: mix(w.moon.cut, 1.06, whole) },
      corona: w.corona * (1 - 0.55 * ramp(away, 0.1, 1.2)), stars: w.stars * (1 - 0.8 * ramp(away, 0.1, 0.8)),
      sun: { ...w.sun, power: w.sun.power + 1.4 * ramp(away, 0, 0.6) },
    };
    const m = resolveOrbs(out)[0]!, s = project(out, v, [m.x, m.y, m.z]);
    last = { x: s.x, y: s.y, r: m.r * s.scale, sun: w.sun.r * w.focal * v.h };
    hint.style.opacity = String(ready && !used && !still.matches ? weight : 0);
    hint.style.transform = `translate(${(s.x - last.r * 0.3).toFixed(1)}px,${s.y.toFixed(1)}px) translate(-50%,-50%)`;
    return out;
  };
}
