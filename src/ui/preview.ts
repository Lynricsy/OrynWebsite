/**
 * 露天银幕：银幕上是真能点的网页，说一句就当场改；公开一段时间，人就聚过来，收回便散。
 * 网页的字在 DOM 里，底色与光由场景按 DOM 的实际位置画。机器醒来、Agent 改页面、倒计时都用定时器，没有画布时照常走完。
 */
import type { Shot } from '../world/engine';
import { rayAt, toScreen } from '../world/lens';
import * as cinema from '../world/realms/cinema';
import type { Vec3, View } from '../world/state';
import { $, Spring, clamp, mix, poke, ramp, still, type Frame, type Play } from './dom';
import { reach, type At } from './reach';

/** 并发唤醒时，各台从点下到能用的秒数；第 8 台最慢，与工具卡里那一轮的 3.92s 对得上 */
const TOOK = [1.31, 1.72, 2.04, 2.46, 2.83, 3.18, 3.57, 3.92] as const;
const ASKS = [
  { id: 'big', say: '按钮大一点', undo: '按钮小回去', doing: '在改按钮的尺寸', done: '按钮变大了' },
  { id: 'took', say: '加上耗时', undo: '去掉耗时', doing: '在给每台标上唤醒耗时', done: '每台都标上了耗时' },
  { id: 'light', say: '换成浅色', undo: '换回深色', doing: '在换配色', done: '网页换成浅色了' },
] as const;
const UNDONE = { big: '按钮改回原来的大小了', took: '耗时去掉了', light: '网页换回深色了' } as const;
const SPANS = [{ name: '1 小时', h: 1 }, { name: '3 小时', h: 3 }, { name: '1 天', h: 24 }, { name: '7 天', h: 168 }] as const;
const HOUR = 3600e3;

/** 每个人从远处哪里来、停在哪里。序号决定一切，所以每次聚拢都是同一群人 */
const noise = (n: number): number => { const s = Math.sin(n * 127.1 + 31.7) * 43758.5453; return s - Math.floor(s); };
interface Walker { home: [number, number]; away: [number, number]; tall: number; wait: number; pace: number }
function crowd(aspect: number): Walker[] {
  const tight = aspect < 1, [cx, cz] = cinema.car(aspect), { lens } = cinema.shot(0.5, aspect, 0);
  return Array.from({ length: cinema.FOLK }, (_, i) => {
    const a = noise(i), b = noise(i + 40), c = noise(i + 80), side = i % 3 === 0 ? -1 : 1;
    // 由远及近排，画的时候近的盖住远的。三三两两地站，按画面宽度铺开，宽屏上让开左边的面板
    const z = mix(tight ? 3 : 8, tight ? 32 : 44, (i / (cinema.FOLK - 1)) ** 0.8), pack = Math.floor(noise(Math.floor(i / 3) + 11) * 9) / 8;
    const across = (tight ? mix(0.06, 0.9, pack) : mix(0.44, 0.93, pack)) + (b - 0.5) * 0.08;
    const { from, dir } = rayAt(lens, { w: aspect, h: 1 }, across * aspect, 0.5);
    let x = from[0] + (dir[0] / dir[2]) * (z - from[2]);
    if (Math.abs(x - cx) < 3 && z > cz - 9) x += 4.2;
    return { home: [x, z], away: [side * (46 + 34 * b) + x * 0.3, z - 26 + 50 * c * (z / 41)], tall: 0.92 + 0.16 * c, wait: 0.2 + 2.6 * a, pace: 0.2 + 0.08 * b };
  });
}
/** 后来的三台车：从哪开来，经过哪里拐弯，停在哪 */
const rides = (tight: boolean): [Vec3, Vec3, Vec3][] => tight
  ? [[[40, 0, 24], [12, 0, 24], [4.5, 0, 15]], [[-46, 0, 14], [-18, 0, 20], [-12, 0, 11]], [[52, 0, 2], [14, 0, 14], [9, 0, 5]]]
  : [[[52, 0, 38], [12, 0, 34], [3, 0, 20]], [[-60, 0, 14], [-22, 0, 26], [-17, 0, 14]], [[66, 0, 4], [20, 0, 18], [12.5, 0, 6]]];

const LOCK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2M3.5 7h9v6.5h-9z"/></svg>';

export function mountPreview(): Play {
  const section = $('#preview'), stage = $('.stage', section), head = $('.head', section), web = $('#web'), portal = $('#portal'), eye = $('#eye');
  web.innerHTML = `
    <div class="web-bar"><p>${LOCK}<span>https://t-k8n3-p5173.你的域名/</span></p><b></b></div>
    <div class="web-main">
      <div class="web-top"><div><h3>唤醒看板</h3><p role="status"></p></div><button type="button" class="web-go"></button></div>
      <ol class="racks">${TOOK.map((_, i) => `<li><button type="button" class="rack"><b>${i + 1}</b><span></span><i></i></button></li>`).join('')}</ol>
    </div>`;
  portal.innerHTML = `
    <p class="portal-say" role="status">点银幕上的网页试试，看着不对就说一句。</p>
    <div class="asks" role="group" aria-label="让 Agent 改这个网页">${ASKS.map(a => `<button type="button" class="btn ghost small">${a.say}</button>`).join('')}</div>
    <div class="access">
      <p class="who">${LOCK}<b></b><button type="button" class="link">看看别人眼里</button></p>
      <div class="tabs" role="radiogroup" aria-label="公开多久">${SPANS.map(s => `<button type="button" role="radio">${s.name}</button>`).join('')}</div>
      <div class="gate-row"><button type="button" class="btn call"></button><button type="button" class="btn ghost" hidden>快进到到期</button></div>
    </div>`;
  const racks = [...web.querySelectorAll<HTMLButtonElement>('.rack')], go = $<HTMLButtonElement>('.web-go', web), sum = $('.web-top p', web), badge = $('.web-bar b', web);
  const pill = $('.web-bar p', web), bar = $('.web-bar', web);
  const say = $('.portal-say', portal), asks = [...portal.querySelectorAll<HTMLButtonElement>('.asks button')];
  const who = $('.who b', portal), peek = $<HTMLButtonElement>('.who .link', portal), spans = [...portal.querySelectorAll<HTMLButtonElement>('.tabs button')];
  const [open, skip] = [...portal.querySelectorAll<HTMLButtonElement>('.gate-row .btn')] as [HTMLButtonElement, HTMLButtonElement];

  /* ---------- 网页里的八台机器 ---------- */
  type Rack = 'off' | 'waking' | 'on';
  const state: Rack[] = TOOK.map(() => 'off'), began = TOOK.map(() => 0), alarms = TOOK.map(() => 0);
  const awake = TOOK.map(() => new Spring(0, 0, 9)), touch = Array.from({ length: 9 }, () => new Spring(0, 0, 12));
  const look = { big: false, took: false, light: false };
  function paint(): void {
    racks.forEach((b, i) => {
      const s = state[i]!, word = s === 'on' ? (look.took ? `${TOOK[i]!.toFixed(1)} 秒` : '醒着') : s === 'waking' ? '在醒' : '睡着';
      b.dataset['s'] = s;
      $('span', b).textContent = word;
      $('i', b).textContent = s === 'on' ? '第 8 代' : '第 7 代';
      b.setAttribute('aria-label', `第 ${i + 1} 台，${word}，令牌${s === 'on' ? '第 8 代' : '第 7 代'}。${s === 'off' ? '唤醒它' : '让它睡下'}`);
    });
    const on = state.filter(s => s === 'on').length, busy = state.includes('waking');
    sum.textContent = on === 8 ? '8 台都醒了，令牌都是第 8 代' : busy ? `在唤醒，已经醒了 ${on} 台` : on ? `醒着 ${on} 台` : '8 台都睡着，令牌是第 7 代';
    go.textContent = on === 8 ? '再来一次' : '同时唤醒 8 台';
    go.disabled = busy && state.every(s => s !== 'off');
    poke();
  }
  function wake(i: number): void {
    if (state[i] !== 'off') return;
    state[i] = 'waking'; began[i] = performance.now();
    alarms[i] = window.setTimeout(() => {
      state[i] = 'on'; awake[i]!.to = 1; paint();
      if (state.every(s => s === 'on') && !queue.length && !ends) say.textContent = '8 台一起醒，第 8 台这次也拿到了新令牌。';
    }, still.matches ? 0 : TOOK[i]! * 1000);
  }
  function sleep(i: number): void { clearTimeout(alarms[i]); state[i] = 'off'; awake[i]!.to = 0; }
  racks.forEach((b, i) => b.addEventListener('click', () => { if (state[i] === 'off') wake(i); else sleep(i); paint(); }));
  go.addEventListener('click', () => {
    if (state.every(s => s === 'on')) state.forEach((_, i) => sleep(i));
    state.forEach((_, i) => wake(i));
    paint();
  });
  [...racks, go].forEach((b, i) => {
    for (const [on, off] of [['pointerenter', 'pointerleave'], ['focus', 'blur']] as const) {
      b.addEventListener(on, () => { touch[i]!.to = 1; poke(); });
      b.addEventListener(off, () => { touch[i]!.to = 0; poke(); });
    }
  });

  /* ---------- 说一句，当场改 ---------- */
  const light = new Spring(0, 0, 5), fresh = new Spring(0, 0, 3.2);
  const queue: number[] = [];
  function work(): void {
    const k = queue[0]; if (k === undefined) return;
    const a = ASKS[k]!;
    say.textContent = `收到，Agent ${a.doing}。`;
    portal.classList.add('is-busy');
    setTimeout(() => {
      const on = look[a.id] = !look[a.id];
      web.classList.toggle(`is-${a.id}`, on);
      asks[k]!.textContent = on ? a.undo : a.say;
      light.to = Number(look.light);
      if (!still.matches) fresh.x = 1;
      queue.shift();
      asks[k]!.disabled = false;
      portal.classList.toggle('is-busy', queue.length > 0);
      say.textContent = `改好了，${on ? a.done : UNDONE[a.id]}。不用拉代码下来跑。`;
      paint(); work();
    }, still.matches ? 0 : 1500);
  }
  asks.forEach((b, k) => b.addEventListener('click', () => { b.disabled = true; queue.push(k); if (queue.length === 1) work(); }));

  /* ---------- 谁能打开 ---------- */
  let span = 0, ends = 0, rush: { from: number; at: number } | null = null, tick = 0, since = 0;
  const lit = new Spring(0, 0, 1.6), night = new Spring(0, 0, 2.2);
  function left(): number {
    if (rush) { const u = clamp((performance.now() - rush.at) / 2400); return rush.from * (1 - u * u * (3 - 2 * u)); }
    return Math.max(0, ends - Date.now());
  }
  function clock(ms: number): string {
    const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), two = (n: number) => String(n).padStart(2, '0');
    return h >= 24 ? `${Math.floor(h / 24)} 天 ${h % 24} 小时` : `${h ? `${h}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  }
  function gate(): void {
    const on = ends > 0;
    portal.classList.toggle('is-open', on); web.classList.toggle('is-open', on);
    who.textContent = on ? `公开中，剩余 ${clock(left())}` : '仅你可访问';
    badge.textContent = on ? '公开中' : '仅你可访问';
    open.textContent = on ? '收回' : `公开 ${SPANS[span]!.name}`;
    open.classList.toggle('call', !on); open.classList.toggle('ghost', on);
    skip.hidden = !on; skip.disabled = rush !== null;
    spans.forEach((b, i) => { b.setAttribute('aria-checked', String(i === span)); b.tabIndex = i === span ? 0 : -1; b.disabled = on; });
    poke();
  }
  function publish(): void {
    ends = Date.now() + SPANS[span]!.h * HOUR; since = 0; lit.to = 1; aim = null;
    say.textContent = `链接发出去了。拿到的人不用登录就能打开，${SPANS[span]!.name}后自动收回。`;
    clearInterval(tick); tick = window.setInterval(beat, 1000);
    gate(); glance();
  }
  function revoke(why: string): void {
    ends = 0; rush = null; since = 0; lit.to = 0; clearInterval(tick);
    say.textContent = `${why}他们的连接当场断开，这个地址又只有你能打开。`;
    if (document.activeElement === skip) open.focus({ preventScroll: true });
    gate(); glance();
  }
  function beat(): void { if (left() <= 0) revoke('到点了，自动收回。'); else gate(); }
  open.addEventListener('click', () => { if (ends) revoke('收回了。'); else publish(); });
  skip.addEventListener('click', () => {
    if (still.matches) { revoke('到点了，自动收回。'); return; }
    rush = { from: left(), at: performance.now() };
    night.to += Math.min(SPANS[span]!.h, 9) * 0.26;
    clearInterval(tick); tick = window.setInterval(beat, 50);
    gate();
  });
  const choose = (i: number): void => { span = i; gate(); };
  spans.forEach((b, i) => {
    b.addEventListener('click', () => choose(i));
    b.addEventListener('keydown', e => {
      const d = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0;
      if (d) { e.preventDefault(); choose((i + d + SPANS.length) % SPANS.length); spans[span]!.focus(); }
    });
  });

  /* ---------- 草地上的人 ---------- */
  let aspect = 1, folk = crowd(1), way = rides(false), hot = -2, aim: number | null = null, spoken = '';
  const at = folk.map(() => 0), step = folk.map((_, i) => i), moving = folk.map(() => 0), lift = folk.map(() => new Spring(0, 0, 9)), mine = new Spring(0, 0, 9);
  /** 车的行程：0 在远处，1 停好，2 又开远了。一直往前开，不倒车 */
  const trip = [0, 0, 0];
  const spot = (i: number): [number, number] => {
    const { home, away } = folk[i]!, k = ramp(at[i]!, 0, 1);
    return [mix(away[0], home[0], k), mix(away[1], home[1], Math.sqrt(k))];
  };
  /** -1 是你自己 */
  const stand = (i: number): Vec3 => { if (i < 0) { const [x, z] = cinema.car(aspect); return [x - 0.32, 2.2, z + 0.3]; } const [x, z] = spot(i); return [x, 1, z]; };
  function glance(): void {
    const on = ends > 0, text = aim === null ? '' : aim < 0 ? (on ? '你：一直能打开。拿到链接的人现在也能。' : '你：能看，也能点。别人打开这个地址，会被拦下。')
      : on ? '他看到的，和你看到的是同一个网页，也能点。' : '他这边断开了，再打开也进不去。';
    eye.hidden = aim === null;
    eye.classList.toggle('is-dark', aim !== null && aim >= 0 && !on);
    if (text !== spoken) eye.textContent = spoken = text;
    poke();
  }
  peek.addEventListener('click', () => {
    // 从近处开始一个个看过去，最后是你自己；没有画布时人群不走动，公开即算到场
    const there = ends > 0 && (still.matches || document.documentElement.classList.contains('no-gl'));
    const all = [...folk.map((_, i) => i).filter(i => there || at[i]! > 0.6).reverse(), -1];
    const next = all[(aim === null ? 0 : all.indexOf(aim) + 1) % all.length]!;
    aim = next === aim ? null : next;
    glance();
  });
  let seenAt: { shot: Shot; view: View } | null = null;
  function find(p: At): number | null {
    if (!seenAt) return null;
    const { shot, view } = seenAt;
    let best: number | null = null, near = Infinity;
    for (let i = -1; i < folk.length; i++) {
      if (i >= 0 && at[i]! < 0.05) continue;
      const c = toScreen(shot.lens, view, stand(i)); if (!c) continue;
      const d = Math.hypot((p.x - c.x) / Math.max(22, (i < 0 ? 1.1 : 0.45) * c.scale), (p.y - c.y) / Math.max(22, (i < 0 ? 1.4 : 1) * c.scale));
      if (d < 1 && d < near) { near = d; best = i; }
    }
    return best;
  }
  reach('preview', {
    over: p => { hot = (p && find(p)) ?? -2; return hot > -2; },
    grab: p => find(p) !== null || aim !== null,
    drop: (p, moved) => { if (moved) return; const h = find(p); aim = h === aim ? null : h; glance(); },
  });
  addEventListener('keydown', e => { if (e.key === 'Escape' && aim !== null) { aim = null; glance(); } });

  /* ---------- 给场景的数 ---------- */
  const box = new Float32Array(40), tone = new Float32Array(40), glow = new Float32Array(16), people = new Float32Array(cinema.FOLK * 4), gait = new Float32Array(cinema.FOLK * 4), cars = new Float32Array(16);
  let size = { w: 760, h: 479 }, sheet = cinema.sheet(1), round = 0.4, top = 1.5, stale = true;
  // 网页里任何一块变了大小（按钮过渡、换行、换屏），底色都跟着挪
  const resize = new ResizeObserver(() => { stale = true; poke(); });
  for (const el of [web, bar, pill, go, ...racks]) resize.observe(el);
  function measure(): void {
    stale = false;
    const u = (2 * sheet.hw) / size.w;
    [...racks, go, pill].forEach((el, i) => {
      let x = el.offsetWidth / 2, y = el.offsetHeight / 2;
      for (let n: HTMLElement | null = el; n && n !== web; n = n.offsetParent as HTMLElement | null) { x += n.offsetLeft; y += n.offsetTop; }
      box.set([x * u - sheet.hw, sheet.hh - y * u, (el.offsetWidth / 2) * u, (el.offsetHeight / 2) * u], i * 4);
    });
    round = 10 * u; top = bar.offsetHeight * u;
  }
  /** 四段各自有多亮：底色加上落在这一段里的机器 */
  function shine(): void {
    const L = light.x, base = [mix(0.045, 1.0, L), mix(0.115, 0.95, L), mix(0.2, 0.84, L)], hot = [mix(1.2, 1.1, L), mix(0.66, 0.6, L), mix(0.27, 0.24, L)];
    glow.fill(0);
    for (let k = 0; k < 4; k++) {
      let share = 0;
      for (let i = 0; i < 8; i++) {
        const x = (box[i * 4]! / sheet.hw + 1) * 2 - 0.5 - k, near = Math.max(0, 1 - Math.abs(x)), area = (box[i * 4 + 2]! * box[i * 4 + 3]! * 4) / (sheet.hw * sheet.hh);
        share += near * area * (awake[i]!.x + 0.14 * touch[i]!.x);
      }
      base.forEach((c, j) => { glow[k * 4 + j] = mix(c, hot[j]!, Math.min(0.85, share)) * (1 + 0.35 * fresh.x); });
    }
  }
  function stroll(f: Frame): void {
    since += f.dt;
    const on = ends > 0;
    folk.forEach((w, i) => {
      const to = on || (aim === i && at[i]! > 0) ? 1 : 0;
      if (still.matches) { at[i] = to; moving[i] = 0; } else {
        const goes = at[i] !== to && since > w.wait * (on ? 1 : 0.35);
        if (goes) { at[i] = clamp(at[i]! + Math.sign(to - at[i]!) * w.pace * f.dt * (on ? 1 : 0.85)); step[i]! += f.dt * 9; poke(); }
        moving[i]! += ((goes ? 1 : 0) - moving[i]!) * Math.min(1, f.dt * 6);
        if (moving[i]! > 0.01 && moving[i]! < 0.99) poke();
      }
      lift[i]!.to = hot === i || aim === i ? 1 : 0; lift[i]!.step(f.dt);
      const [x, z] = spot(i), k = at[i]!;
      people.set([x, z, step[i]!, (0.22 + 0.78 * Math.max(moving[i]!, 1 - ramp(k, 0.75, 1))) * (i % 4 === 3 ? 0.15 : 1)], i * 4);
      gait.set([ramp(k, 0, 0.12), moving[i]!, lift[i]!.x, w.tall], i * 4);
    });
    mine.to = hot === -1 || aim === -1 ? 1 : 0; mine.step(f.dt);
    const [cx, cz] = cinema.car(aspect);
    cars.set([cx, cz, 0, 0], 0);
    way.forEach((r, i) => {
      const goal = on ? 1 : trip[i]! >= 1 ? 2 : 0;
      if (still.matches) trip[i] = Number(on);
      else if (trip[i] !== goal && since > (on ? 0.8 + 1.1 * i : 0.3 + 0.5 * i)) {
        const dir = on && trip[i]! > 1 ? 1 : Math.sign(goal - trip[i]!);
        trip[i]! += dir * f.dt * 0.2;
        if (trip[i]! >= 2) trip[i] = 0;
        else if ((trip[i]! - goal) * dir > 0 && !(on && trip[i]! > 1 + f.dt)) trip[i] = goal;
        poke();
      }
      const t = trip[i]!, back = t > 1, u = ramp(back ? 2 - t : t, 0, 1), v = 1 - u, [a, b, c] = back ? [r[0], [r[2][0] * 1.5, 0, r[2][2] - 9] as Vec3, r[2]] : r;
      const on2 = (j: 0 | 2) => a[j] * v * v + 2 * b[j] * u * v + c[j] * u * u, slope = (j: 0 | 2) => (2 * v * (b[j] - a[j]) + 2 * u * (c[j] - b[j])) * (back ? -1 : 1);
      const [dx, dz] = [slope(0), slope(2)], drive = 1 - ramp(Math.abs(1 - t), 0.02, 0.1);
      // 车头朝 -z 时角度为 0
      cars.set([on2(0), on2(2), Math.atan2(dx, -dz), (1 - drive) * ramp(Math.min(t, 2 - t), 0, 0.08)], (i + 1) * 4);
    });
  }
  function pin(q: { x: number; y: number }[]): string {
    const [a, b, c, d] = q as [At, At, At, At], { w, h } = size;
    const dx1 = b.x - c.x, dx2 = d.x - c.x, dx3 = a.x - b.x + c.x - d.x, dy1 = b.y - c.y, dy2 = d.y - c.y, dy3 = a.y - b.y + c.y - d.y;
    const den = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
    const m = [(b.x - a.x + g * b.x) / w, (b.y - a.y + g * b.y) / w, 0, g / w, (d.x - a.x + k * d.x) / h, (d.y - a.y + k * d.y) / h, 0, k / h, 0, 0, 1, 0, a.x, a.y, 0, 1];
    return `matrix3d(${m.map(v => v.toFixed(6)).join(',')})`;
  }
  paint(); gate();

  return {
    section: 'preview',
    frame: f => {
      for (const s of [...awake, ...touch, light, fresh, lit, night]) s.step(f.dt);
      stroll(f);
      if (state.includes('waking') || rush) poke();
    },
    shot: (p, wide) => {
      if (wide !== aspect) { aspect = wide; folk = crowd(wide); way = rides(wide < 1); sheet = cinema.sheet(wide); stale = true; }
      if (stale) measure();
      shine();
      const now = performance.now();
      for (let i = 0; i < 9; i++) tone.set([i < 8 ? awake[i]!.x : 0, touch[i]!.x, state[i] === 'waking' ? clamp((now - began[i]!) / 1000 / TOOK[i]!) : 0, 0], i * 4);
      // 手机上银幕紧跟在标题下面，草地留在银幕与面板之间
      const s = cinema.shot(p, wide, wide < 1 ? 0.5 - (head.offsetTop + head.offsetHeight + 16 + size.h / 2) / innerHeight : 0.105);
      s.values = { ...s.values, box, tone, glow, folk: people, gait, car: cars, page: [light.x, round, top, fresh.x], yard: [lit.x, night.x, mine.x, trip.some(t => t > 0) ? 4 : 1] };
      return s;
    },
    post: () => cinema.post(light.x),
    place: (shot, view, seen) => {
      seenAt = { shot, view };
      const o = stage.getBoundingClientRect(), show = ramp(seen, 0.45, 0.95);
      // 网页的排版宽度就取它在画面里的实际宽度：字不必缩放，手机上的按钮也不会变小
      const w = Math.round(clamp(view.w < view.h ? 0.93 * view.w : Math.min(0.52 * view.w, 0.86 * view.h), 320, 820)), h = Math.round((w * sheet.hh) / sheet.hw);
      if (w !== size.w || h !== size.h) { size = { w, h }; web.style.width = `${w}px`; web.style.height = `${h}px`; stale = true; poke(); }
      const quad = cinema.corners(sheet).map(c => toScreen(shot.lens, view, c));
      const whole = quad.every(q => q) ? quad.map(q => ({ x: q!.x - o.left, y: q!.y - o.top })) : null;
      web.style.opacity = whole ? show.toFixed(3) : '0';
      web.style.pointerEvents = whole && show > 0.5 ? '' : 'none';
      if (whole) web.style.transform = pin(whole);
      const above = aim === null ? null : toScreen(shot.lens, view, aim < 0 ? [stand(-1)[0], 3.1, stand(-1)[2]] : [stand(aim)[0], 2.1, stand(aim)[2]]);
      if (above) eye.style.transform = `translate(${clamp(above.x - o.left, 140, view.w - 140).toFixed(1)}px,${(above.y - o.top).toFixed(1)}px) translate(-50%,-100%)`;
    },
  };
}
