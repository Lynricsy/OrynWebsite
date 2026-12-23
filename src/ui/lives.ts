/** 三种寿命：沙箱用完即焚，orb 冻结再醒，box 掉线会自己回来。点球和点按钮是同一件事。 */
import { portrait, lifeSpots } from '../story';
import { project, type View, type World } from '../world/state';
import { $, Spring, clamp, poke, type Frame } from './dom';
import { reach } from './reach';

export function mountLives(splash: (x: number, z: number, power: number) => void) {
  const tags = [...document.querySelectorAll<HTMLElement>('#lives-tags article')];
  const buttons = tags.map(t => $<HTMLButtonElement>('button', t)), says = tags.map(t => $('[role=status]', t));
  /** 沙箱还在不在、orb 冻结程度、box 在不在线 */
  const alive = new Spring(1, 1, 7), ice = new Spring(0, 0, 2.6), online = new Spring(1, 1, 8), flash = new Spring(0, 0, 4);
  let touched = false, burnt = 0, down = false, last: World | null = null, view: View = { w: 1, h: 1 };
  const say = (i: number, text: string) => { says[i]!.textContent = text; };
  const ring = (i: number, power: number) => { const o = last?.orbs[i]; if (o) splash(o.x, o.z, power); };

  function act(i: number): void {
    if (i === 0) {
      if (burnt) { burnt = 0; alive.to = 1; say(0, '新的一台，和上一台没有关系'); buttons[0]!.textContent = '用完，销毁'; ring(0, 0.8); return; }
      burnt = 1; alive.to = 0; flash.x = 1; flash.to = 0;
      say(0, '已销毁，里面的东西一点不留'); buttons[0]!.textContent = '再开一台'; ring(0, 2);
    } else if (i === 1) {
      const to = (touched ? ice.to : ice.x) > 0.5 ? 0 : 1;
      touched = true; ice.to = to;
      say(1, to ? '已冻结，文件和进程原样留着' : '醒了，接着刚才的地方'); buttons[1]!.textContent = to ? '打开线程，唤醒' : '闲下来，冻结'; ring(1, 1.2);
    } else if (!down) {
      down = true; online.to = 0; buttons[2]!.disabled = true;
      // 不按帧计时：没有画布时每帧的更新不会跑到这里
      setTimeout(() => { down = false; online.to = 1; buttons[2]!.disabled = false; say(2, '自己回来了，地址没变，数据还在'); ring(2, 1.2); poke(); }, 1800);
      say(2, '掉线了，正在拉起…'); ring(2, 1.6);
    }
    poke();
  }
  buttons.forEach((b, i) => b.addEventListener('click', () => act(i)));

  const hit = (x: number, y: number): number => !last ? -1 : last.orbs.slice(0, 3).findIndex((o, i) => {
    const s = project(last!, view, [o.x, o.y, o.z]), r = (i === 0 ? Math.max(o.r, 0.4) : o.r) * s.scale;
    return Math.hypot(x - s.x, y - s.y) < Math.max(r, 24);
  });
  let on = -1;
  reach('lives', {
    over: at => { on = at ? hit(at.x, at.y) : -1; return on >= 0; },
    grab: at => (on = hit(at.x, at.y)) >= 0,
    drop: (_at, moved) => { if (!moved && on >= 0) act(on); },
  });

  return (w: World, v: View, f: Frame, weight: number): World => {
    // 没动过手时，随落日自己演一遍：orb 睡去
    if (!touched) ice.x = ice.to = clamp((f.lag - 0.5) / 0.4);
    alive.step(f.dt); ice.step(f.dt); online.step(f.dt); flash.step(f.dt);
    view = v;
    if (!portrait(v)) lifeSpots(v).forEach(([x], i) => tags[i]!.style.setProperty('--x', `${(x * v.h).toFixed(1)}px`));
    if (weight <= 0) { last = null; return w; }
    const lit = [1 + flash.x * 5, 1 - 0.86 * ice.x, online.x] as const;
    const orbs = w.orbs.map((o, i) => {
      if (i > 2) return o;
      const r = i === 0 ? o.r * Math.max(0, alive.x) * (1 + 0.35 * flash.x) : o.r;
      return { ...o, r, y: o.y + (i === 0 ? r - o.r + flash.x * 0.5 : 0), awake: lit[i]! * (i === on ? 1.35 : 1), frost: i === 1 ? ice.x : 0 };
    });
    return (last = { ...w, orbs });
  };
}
