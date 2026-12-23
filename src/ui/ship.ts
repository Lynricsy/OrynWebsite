/**
 * 发射：一项检查是一条吊臂，过了才松开。没过的那项，日志沿着线送回地面上的线程，修好再沿线送上去。
 * 检查的推进用定时器而不是按帧，没有画布时也照常走完。
 */
import type { Shot } from '../world/engine';
import { toScreen } from '../world/lens';
import * as pad from '../world/realms/pad';
import type { View } from '../world/state';
import { $, Spring, clamp, poke, ramp, still, type Play } from './dom';
import { reach, type At } from './reach';

type State = 'run' | 'ok' | 'bad';
const CHECKS = [
  { name: '类型检查', took: '18 秒', fix: '漏了一种返回值' },
  { name: '单元测试', took: '1 分 04 秒', fix: '断言还是旧结果' },
  { name: '构建镜像', took: '2 分 31 秒', fix: '基础镜像的标签写错了' },
  { name: '端到端', took: '3 分 12 秒', fix: '第 8 台唤醒时还拿着旧令牌' },
  { name: '安全扫描', took: '46 秒', fix: '有个依赖要升级' },
] as const;
const WORD: Record<State, string> = { run: '在跑', ok: '', bad: '没过，点开日志' };
const TONE: Record<State, readonly [number, number, number]> = { run: [1, 0.62, 0.26], ok: [0.3, 1, 0.62], bad: [1, 0.09, 0.05] };
/** 点火到出画的秒数 */
const FLIGHT = 10;
const height = (u: number): number => (u < 1.5 ? 0 : 2 * (u - 1.5) ** 2.55);

export function mountShip(): Play {
  const section = $('#ship'), host = $('#ship-checks'), say = $('#ship-say'), merge = $<HTMLButtonElement>('#ship-merge'), again = $<HTMLButtonElement>('#ship-again');
  host.innerHTML = CHECKS.map(c => `<li><button type="button"><i aria-hidden="true"></i><b>${c.name}</b><span></span></button></li>`).join('');
  const rows = [...host.querySelectorAll('button')];

  const state: State[] = CHECKS.map(() => 'run');
  let sent = false, begun = false, u = 0, hot = -1, pull = 0, held: At | null = null, timer = 0;
  let seenAt: { shot: Shot; view: View } | null = null;
  const open = CHECKS.map(() => new Spring(0, 0, 2.6)), vent = CHECKS.map(() => new Spring(0, 0, 1.5)), touch = CHECKS.map(() => new Spring(0, 0, 12));
  const tone = CHECKS.map(() => TONE.run.map(x => new Spring(x, x, 6)));
  const strain = new Spring(0, 0, 9), wire = { at: new Spring(0, 0, 2.2), on: new Spring(0, 0, 4), red: 0, arm: 3 }, awake = new Spring(1, 1, 4);
  const arm = new Float32Array(20), lamp = new Float32Array(20);

  const after = (ms: number, then: () => void): void => { clearTimeout(timer); timer = window.setTimeout(then, ms); };
  const ready = (): boolean => state.every(s => s === 'ok');
  function set(i: number, s: State): void {
    if (s === 'ok' && state[i] !== 'ok') vent[i]!.x = 1;
    state[i] = s;
    paint();
  }
  function paint(): void {
    rows.forEach((b, i) => {
      const s = state[i]!;
      b.dataset['s'] = s;
      $('span', b).textContent = s === 'ok' ? CHECKS[i]!.took : WORD[s];
      b.disabled = sent;
    });
    merge.disabled = !ready();
    merge.hidden = sent;
    again.hidden = !sent;
    section.classList.toggle('is-sent', sent);
    poke();
  }
  function pulse(i: number, up: boolean): void {
    wire.arm = i; wire.red = up ? 0 : 1;
    wire.at.x = up ? 0 : 1; wire.at.v = 0; wire.at.to = up ? 1 : 0; wire.on.to = 1;
  }

  /** 从第 i 项往后逐项出结果；端到端第一次一定挂，好让人看到日志怎么回来 */
  function check(i: number, first: boolean): void {
    if (first && i === 3) { fail(i, () => check(i + 1, first)); return; }
    set(i, 'ok');
    if (ready()) settle();
    else after(850, () => check(i + 1, first));
  }
  function settle(): void { say.textContent = `${CHECKS.length} 项全绿。合不合并，你说了算。`; wire.on.to = 0; paint(); }
  function fail(i: number, then = settle): void {
    const { name, fix } = CHECKS[i]!;
    set(i, 'bad'); pulse(i, false);
    say.textContent = `${name}没过，失败日志已送回这条线程。`;
    after(2400, () => {
      say.textContent = `Agent 看完日志在改：${fix}。`; awake.to = 2.4; wire.on.to = 0; poke();
      after(2200, () => {
        say.textContent = `修复已推送，${name}重跑。`; awake.to = 1; pulse(i, true); set(i, 'run');
        after(1900, () => { set(i, 'ok'); if (ready()) settle(); else after(700, then); });
      });
    });
  }
  function start(): void {
    sent = false; state.fill('run');
    say.textContent = `新提交推上去了，${CHECKS.length} 项检查在跑。`;
    paint();
    after(u > 0 ? 3200 : 1200, () => check(0, true));
  }
  /** 全绿之后可以亲手弄坏一项；其余时候只报它现在怎么样 */
  function press(i: number): void {
    if (sent) return;
    if (ready()) fail(i);
    else say.textContent = state[i] === 'bad' ? `${CHECKS[i]!.name}：${CHECKS[i]!.fix}。日志已经在线程里了。` : state[i] === 'ok' ? `${CHECKS[i]!.name}过了，用时 ${CHECKS[i]!.took}。` : `${CHECKS[i]!.name}还在跑。`;
    poke();
  }
  function launch(): void {
    if (!ready() || sent) return;
    clearTimeout(timer);
    sent = true; wire.on.to = 0;
    say.textContent = '合并了，这条线程标记为已交付。';
    paint();
    again.focus({ preventScroll: true });
  }
  rows.forEach((b, i) => {
    b.addEventListener('click', () => press(i));
    for (const [on, off] of [['pointerenter', 'pointerleave'], ['focus', 'blur']] as const) {
      b.addEventListener(on, () => { hot = i; poke(); });
      b.addEventListener(off, () => { hot = -1; poke(); });
    }
  });
  merge.addEventListener('click', launch);
  again.addEventListener('click', () => { start(); rows[0]!.focus({ preventScroll: true }); });
  new IntersectionObserver((e, io) => { if (e.some(x => x.isIntersecting) && !begun) { begun = true; io.disconnect(); start(); } }, { threshold: 0.6 }).observe(say);
  paint();

  /* ---------- 直接上手：点吊臂，或把火箭往上提 ---------- */
  function find(at: At): number | 'rocket' | null {
    if (!seenAt || sent || u > 0) return null;
    const { shot, view } = seenAt;
    for (let i = 0; i < CHECKS.length; i++) {
      const c = toScreen(shot.lens, view, pad.tip(i, open[i]!.x));
      if (c && Math.abs(at.y - c.y) < 18 && Math.abs(at.x - c.x) < Math.max(26, 6 * c.scale)) return i;
    }
    const a = toScreen(shot.lens, view, [0, pad.ROCKET.base, 0]), b = toScreen(shot.lens, view, [0, pad.ROCKET.top, 0]);
    return a && b && at.y < a.y && at.y > b.y && Math.abs(at.x - a.x) < Math.max(22, pad.ROCKET.r * a.scale) ? 'rocket' : null;
  }
  reach('ship', {
    over: at => { const h = at && find(at); hot = typeof h === 'number' ? h : -1; return h !== null; },
    grab: at => { if (find(at) === null) return false; held = at; return true; },
    drag: at => { if (held && find(held) === 'rocket') { pull = clamp((held.y - at.y) / 130); strain.to = ready() ? 5 * pull : 0.9 * pull; } },
    drop: (_, moved) => {
      const h = held && find(held);
      if (!moved && typeof h === 'number') press(h);
      else if (h === 'rocket' && (!moved || pull > 0.1)) {
        if (!ready()) { const n = state.filter(s => s !== 'ok').length; say.textContent = `还有 ${n} 项没过，吊臂没松，起飞不了。`; }
        else if (pull > 0.6) launch();
        else say.textContent = '往上提，或者点「合并」。';
      }
      held = null; pull = 0; strain.to = 0;
    },
  });

  return {
    section: 'ship',
    frame: f => {
      if (still.matches) u = sent ? FLIGHT : 0;
      else if (sent ? u < FLIGHT : u > 0) { u = clamp(u + (sent ? f.dt : -3.4 * f.dt), 0, FLIGHT); poke(); }
      CHECKS.forEach((_, i) => {
        open[i]!.to = state[i] === 'ok' || u > 0 ? 1 : 0;
        touch[i]!.to = hot === i ? 1 : 0;
        for (const s of [open[i]!, vent[i]!, touch[i]!]) s.step(f.dt);
        tone[i]!.forEach((s, k) => { s.to = TONE[state[i]!][k]!; s.step(f.dt); });
      });
      for (const s of [strain, wire.at, wire.on, awake]) s.step(f.dt);
    },
    shot: (p, aspect) => {
      const thrust = ramp(u, 0, 1.3), h = height(u) + strain.x, s = pad.shot(p, aspect, ramp(u, 2.4, 7.5)), quake = still.matches ? 0 : 0.0045 * thrust * Math.exp(-h / 90);
      s.lens.shift![0] += quake * Math.sin(u * 71); s.lens.shift![1] += quake * Math.sin(u * 83 + 1);
      CHECKS.forEach((_, i) => {
        const dim = (state[i] === 'bad' ? 2.6 : 1) * (1 - ramp(u, 1, 3));
        arm.set([pad.swing(open[i]!.x), pad.ARMS[i]!, vent[i]!.x, touch[i]!.x], i * 4);
        lamp.set([...tone[i]!.map(s => s.x * dim), 0], i * 4);
      });
      s.values = {
        ...s.values, arm, lamp, awake: awake.x,
        fly: [h, thrust, 78 * (1 - Math.exp(-u * 0.42)), 9 + 15 * (1 - Math.exp(-u * 0.35))],
        wire: [wire.at.x, wire.red, wire.on.x, pad.ARMS[wire.arm]!],
      };
      return s;
    },
    post: p => { const base = pad.post(p), fire = ramp(u, 0, 1.3) * (1 - ramp(u, 5, 9)); return { ...base, bloom: base.bloom! + 0.12 * fire, exposure: base.exposure! * (1 - 0.18 * fire) }; },
    place: (shot, view, seen) => {
      seenAt = { shot, view };
      const top = host.parentElement!.getBoundingClientRect().top, show = seen * (1 - ramp(u, 0, 0.8)) * ramp(1 - Math.abs(shot.lens.pitch ?? 0), 0.72, 0.94);
      host.style.opacity = show.toFixed(3);
      host.classList.toggle('is-away', show < 0.5);
      if (show < 0.02) return;
      rows.forEach((b, i) => {
        const c = toScreen(shot.lens, view, pad.label(i));
        if (c) b.style.transform = `translate(${c.x.toFixed(1)}px,${(c.y - top).toFixed(1)}px) translateY(-50%)`;
      });
    },
  };
}
