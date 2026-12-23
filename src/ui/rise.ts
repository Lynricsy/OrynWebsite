/** 万机：从一颗球拉升到整片夜海。指针经过的地方机器会亮，点一下，光波把一整片叫醒，过一会儿它们又睡回去。 */
import type { Lens } from '../world/engine';
import { groundAt } from '../world/lens';
import * as field from '../world/realms/field';
import type { View } from '../world/state';
import { $, Spring, clamp, line, mix, poke, ramp, still, type Play } from './dom';
import { reach } from './reach';

const LIFE = 5.5;
export function mountRise(): Play {
  const a = $('#rise-a'), b = $('#rise-b'), c = $('#rise-c'), wake = $<HTMLButtonElement>('#rise-wake'), say = $('#rise-say');
  const glow = new Spring(0, 0, 9), tx = new Spring(0, 0, 16), tz = new Spring(0, 0, 16);
  let lens: Lens | null = null, view: View = { w: 1, h: 1 }, span = 1, age = LIFE, wave: [number, number] = [0, 0], size = 1;

  const spot = (x: number, y: number) => (lens ? groundAt(lens, view, x, y, 0.29) : null);
  function send(at: [number, number]): void {
    wave = at; age = 0; size = span;
    say.textContent = '醒了。没事做的话，过一会儿又自己冻结。';
    poke();
  }
  wake.addEventListener('click', () => send(spot(view.w * 0.55, view.h * 0.7) ?? [33, 16]));
  reach('rise', {
    over: at => {
      const g = at && spot(at.x, at.y);
      glow.to = g ? 1 : 0;
      if (!g) return false;
      if (glow.x < 0.02) { tx.x = g[0]; tz.x = g[1]; }
      tx.to = g[0]; tz.to = g[1];
      return true;
    },
    grab: at => !!spot(at.x, at.y),
    drop: (at, moved) => { const g = spot(at.x, at.y); if (g && !moved) send(g); },
  });
  return {
    section: 'rise', post: field.post,
    frame(f) {
      line(a, f.lag, 0.02, 0.2); line(b, f.lag, 0.32, 0.56); line(c, f.lag, 0.84, 2);
      const on = ramp(f.lag, 0.24, 0.34);
      wake.parentElement!.style.opacity = on.toFixed(3);
      wake.parentElement!.inert = on < 0.5;
      glow.step(f.dt); tx.step(f.dt); tz.step(f.dt);
      if (age < LIFE && !still.matches) { age += f.dt; poke(); }
    },
    shot(p, aspect) {
      const s = field.shot(p, aspect), eye = s.lens.pos;
      span = Math.max(3, Math.hypot(eye[0], eye[1], eye[2]) * mix(0.35, 0.9, ramp(p, 0.3, 0.8)));
      // 没有动画时直接停在「整片已醒」的那一刻
      const t = still.matches && age < LIFE ? 1.2 : age;
      s.values['wave'] = [wave[0], wave[1], size * 1.1 * (1 - Math.exp(-t * 1.1)), clamp(t * 6) * (1 - ramp(t, 2.2, LIFE))];
      s.values['touch'] = [tx.x, tz.x, Math.max(0.9, span * 0.07), glow.x * 1.3];
      return s;
    },
    place(s, v) { lens = s.lens; view = v; },
  };
}
