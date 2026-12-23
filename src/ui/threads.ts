/** 水面上的机器：点一下冻结或唤醒，再开一条就多一台。球在画布里，按钮在 DOM 里，两者由同一个投影对齐。 */
import { project, type View, type World } from '../world/state';
import { THREAD_SLOTS } from '../story';
import { $, Spring, clamp, type Frame } from './dom';

const TITLES = ['并发唤醒时的旧令牌', '修 git 代理的 403', '验证 Android 推送', '升级 Go 1.27', '重写接口文档', '排查内存泄漏'];
interface Unit { el: HTMLButtonElement; label: HTMLElement; open: boolean; awake: boolean; size: Spring; light: Spring; ice: Spring }

/** onChange 在机器状态改变时调用，参数是那台机器在水面上的位置（还没画过时为 null） */
export function mountThreads(onChange: (at: { x: number; z: number } | null) => void) {
  const host = $('#orbs');
  const add = $<HTMLButtonElement>('#orb-add');
  const units: Unit[] = TITLES.map((title, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'orb';
    el.innerHTML = `<span class="orb-tag"><b>${title}</b><i></i></span>`;
    host.append(el);
    const open = i < 3, awake = i !== 1;
    const u: Unit = { el, label: el.querySelector('i')!, open, awake, size: new Spring(open ? 1 : 0, open ? 1 : 0, 7), light: new Spring(awake ? 1 : 0), ice: new Spring(awake ? 0 : 1, awake ? 0 : 1, 2.6) };
    el.addEventListener('click', () => { u.awake = !u.awake; paint(u); splash(i); });
    paint(u);
    return u;
  });
  let last: World | null = null;

  function splash(i: number): void {
    onChange(last?.orbs[i] ?? null);
  }
  function paint(u: Unit): void {
    u.el.hidden = !u.open;
    u.size.to = u.open ? 1 : 0;
    u.light.to = u.awake ? 1 : 0;
    u.ice.to = u.awake ? 0 : 1;
    u.label.textContent = u.awake ? '运行中' : '已冻结，点一下唤醒';
    u.el.setAttribute('aria-pressed', String(u.awake));
  }
  add.addEventListener('click', () => {
    const i = units.findIndex(u => !u.open);
    if (i < 0) return;
    const u = units[i]!;
    u.open = true; u.awake = true; u.light.x = 0; u.ice.x = 0;
    paint(u); splash(i);
    if (units.every(x => x.open)) { add.disabled = true; add.textContent = '先用这六台试试'; }
  });

  /** Docker、Sysbox、Firecracker、本机 Runner 各是一种外壳；最后一种就是没有隔离的普通进程 */
  const SHELLS: readonly (readonly [number, number, number])[] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const shell = [new Spring(0, 0, 5), new Spring(0, 0, 5), new Spring(0, 0, 5)] as const;
  const note = $('#backend-note');
  const radios = [...document.querySelectorAll<HTMLButtonElement>('.backends [role=radio]')];
  const pick = (b: HTMLButtonElement, focus = false) => {
    radios.forEach(r => { r.setAttribute('aria-checked', String(r === b)); r.tabIndex = r === b ? 0 : -1; });
    note.textContent = b.dataset['note']!;
    SHELLS[radios.indexOf(b)]!.forEach((s, i) => { shell[i]!.to = s; });
    units.forEach((u, i) => { if (u.open) splash(i); });
    if (focus) b.focus();
  };
  radios.forEach((b, i) => {
    b.tabIndex = i ? -1 : 0;
    b.addEventListener('click', () => pick(b));
    b.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (d) { e.preventDefault(); pick(radios[(i + d + radios.length) % radios.length]!, true); }
    });
  });

  /** 把每台机器的状态叠到插值后的世界上。weight = 状态生效程度，presence = 按钮层的在场程度 */
  return (w: World, v: View, f: Frame, weight: number, presence: number): World => {
    shell.forEach(s => s.step(f.dt));
    units.forEach(u => { u.size.step(f.dt); u.light.step(f.dt); u.ice.step(f.dt); });
    host.style.opacity = String(presence);
    host.inert = presence < 0.9;
    if (weight <= 0) return w;
    const orbs = w.orbs.map((o, i) => {
      const u = units[i];
      if (!u || i >= THREAD_SLOTS) return o;
      const m = (a: number, b: number) => a + (b - a) * weight;
      const s = Math.max(0, u.size.x);
      return { ...o, r: o.r * m(1, s), y: o.y - o.r * m(0, 1 - s), awake: m(o.awake, u.light.x), frost: m(o.frost, clamp(u.ice.x)) };
    });
    last = { ...w, orbs, shell: [shell[0].x * weight, shell[1].x * weight, shell[2].x * weight] };
    if (presence > 0) orbs.forEach((o, i) => {
      const u = units[i];
      if (!u || !u.open) return;
      const s = project(w, v, [o.x, o.y, o.z]), d = o.r * s.scale * 2;
      const size = Math.max(d, 44);
      u.el.style.cssText = `width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;transform:translate(${(s.x - size / 2).toFixed(1)}px,${(s.y - size / 2).toFixed(1)}px)`;
    });
    return last;
  };
}
