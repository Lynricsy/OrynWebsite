/**
 * 印刷车间里的一次选版。三版设计都印在同一条纸带上：选一版，机器就换版开印；
 * 往回拉纸带，前面印过的版会一页页退回来，立牌上的手机稿与选中项跟着纸面走。
 */
import * as studio from '../world/realms/studio';
import type { Lens } from '../world/engine';
import { rayAt, toScreen } from '../world/lens';
import type { View } from '../world/state';
import { $, Spring, clamp, mix, poke, ramp, still, type Frame, type Play } from './dom';
import { reach, type At } from './reach';

const LOOKS = [
  { id: 'calm', name: '冷静', line: '唤醒更稳，<br>推送更快。', ink: [0.12, 0.42, 0.5], tone: [0.1, 0.2, 0.23] },
  { id: 'press', name: '印刷', line: '第二点三版<br>今日付印', ink: [0.012, 0.045, 0.36], tone: [0.06, 0.13, 0.42] },
  { id: 'loud', name: '高对比', line: '<b>v2.3</b><br>到了', ink: [1, 0.115, 0.032], tone: [1.05, 0.23, 0.07] },
] as const;
const MARK = '<svg viewBox="0 0 32 32"><path d="M20.1 4.52A12 12 0 1 0 20.1 27.48Z"/><path d="M24 4h3v24h-3Z"/></svg>';
const page = (l: (typeof LOOKS)[number]) => `<span class="pg look-${l.id}">${MARK}<strong>${l.line}</strong><small>并发唤醒、Android 推送、发布页</small><em>查看更新</em></span>`;

const { LENGTH, PAGE } = studio;
/** 立牌照着纸带上的这一段：前沿从 READ 走到 READ + SPAN，手机稿从上到下换完 */
const READ = 6, SPAN = 6;
const HOME = { s: 13, tall: 8, x: -2.9 };         // 拉手停在纸上的位置；竖屏时让开底部的小样
const SCREEN = { w: 240, h: 466 };                 // 立牌正面的 CSS 尺寸，再由单应变换贴到场景里
const IDLE = 0.22;                                 // 没人碰时每秒走多少米纸

/** 一段连续印着同一版的纸。end 是它最下游的边，用纸自身的坐标（纸长减走纸量），所以印完就不再变；最后一段往下游无限延伸 */
interface Run { look: number; end: number }

export function mountBoard(): Play {
  const host = $('#board'), stage = host.closest<HTMLElement>('.stage')!;
  host.innerHTML = `<div class="looks" role="radiogroup" aria-label="选一版设计">${LOOKS.map((l, i) => `<button type="button" role="radio" class="look" data-i="${i}"><span class="sheet" aria-hidden="true">${page(l)}</span><span class="look-name">${l.name}</span></button>`).join('')}</div>
    <p class="follow">手机稿正跟着「<b></b>」走。<span>选定后可以导出成前端工程、PDF，或直接部署到 box。</span></p>
    <div class="handset" aria-hidden="true"><div></div><div></div></div>
    <button type="button" class="chip tug" role="slider" aria-orientation="vertical" aria-label="纸带" aria-valuemin="1" aria-valuemax="3"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 9l4-5 4 5M8 15l4 5 4-5"/></svg><span>拉纸带，前几版还在上面</span></button>
    <button type="button" class="chip swap">点滚筒，换下一版</button>`;
  const looks = [...host.querySelectorAll<HTMLButtonElement>('.look')], named = $('.follow b', host);
  const handset = $('.handset', host), [under, over] = [...handset.children] as [HTMLElement, HTMLElement];
  const tug = $('.tug', host), swap = $('.swap', host);

  /* ---------- 纸带 ---------- */
  // 三版都已经印在纸上：最新的在印版这头，更早的两版在下游
  const runs: Run[] = [{ look: 0, end: LENGTH + 1 }, { look: 2, end: LENGTH + 1 + 2 * PAGE }, { look: 1, end: LENGTH + 1 + 4 * PAGE }];
  const feed = new Spring(0, 0, 2.7);
  let inked = 0, was = 0, speed = 0, clock = 0;
  let want = 0, touched = false;
  /** 正在被手拉着：抓住的那一点在纸上的坐标 */
  let held: { m: number; x: number; s: number; v: number } | null = null, follows = false;
  const front = (r: Run) => r.end + feed.x;
  const lookAt = (s: number): number => { let k = 0; while (k < runs.length - 1 && front(runs[k]!) <= s) k++; return runs[k]!.look; };

  const swapT = new Spring(1, 1, 5);
  let oldPlate: Run = { ...runs[0]! };
  const inkA = LOOKS[0].ink.map(c => new Spring(c, c, 9)), inkB = LOOKS[0].ink.map(c => new Spring(c, c, 4.5));

  /** 换版开印：新版从压线处开始，机器一直走到它铺满整条纸带 */
  function print(i: number): void {
    const top = runs[0]!;
    if (top.look !== i) {
      oldPlate = { ...top };
      if (top.end + inked < 0.4) top.look = i;
      else runs.unshift({ look: i, end: -inked });
      runs.length = Math.min(runs.length, 12);
      swapT.x = still.matches ? 1 : 0; swapT.to = 1;
      LOOKS[i]!.ink.forEach((c, k) => { inkA[k]!.to = c; inkB[k]!.to = c; });
    }
    feed.to = Math.max(feed.to, LENGTH + 1 - runs[0]!.end);
    follows = false;
    choose(i);
  }
  function choose(i: number): void {
    if (i === want && named.textContent) return;
    want = i;
    looks.forEach((b, k) => { b.setAttribute('aria-checked', String(k === i)); b.tabIndex = k === i ? 0 : -1; });
    named.textContent = LOOKS[i]!.name;
    tug.setAttribute('aria-valuenow', String(i + 1));
    tug.setAttribute('aria-valuetext', `读到「${LOOKS[i]!.name}」`);
  }
  const pick = (i: number, focus = false) => { touched = true; print(i); if (focus) looks[i]!.focus(); poke(); };
  const next = () => pick((want + 1) % 3);

  /* ---------- 小样与按钮 ---------- */
  const hint = new Spring(0, 0, 8);
  let hinted = 0;
  const preview = (i: number | null) => { if (i !== null) hinted = i; hint.to = i !== null && i !== runs[0]!.look ? 1 : 0; poke(); };
  looks.forEach((b, i) => {
    b.addEventListener('click', () => { pick(i); preview(null); });
    b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') preview(i); });
    b.addEventListener('pointerleave', () => preview(null));
    b.addEventListener('keydown', e => {
      const d = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0;
      if (d) { e.preventDefault(); pick((i + d + 3) % 3, true); }
    });
  });
  swap.addEventListener('click', next);
  tug.addEventListener('keydown', e => {
    const d = ['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : ['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    touched = follows = true;
    feed.to += d * 2.4;
    poke();
  });

  /* ---------- 手 ---------- */
  let lens: Lens | null = null, view: View = { w: 1, h: 1 };
  /** 离指针最近的纸长。只在上一刻附近找，指针滑出纸面或越过滚筒也不会跳段 */
  function nearest(at: At, x: number, from: number, reachBy: number): number {
    let best = from, d = Infinity;
    for (let s = Math.max(0.4, from - reachBy); s <= Math.min(LENGTH, from + reachBy); s += 0.1) {
      const [z, y] = studio.along(s), q = toScreen(lens!, view, [x, y, z]);
      const k = q ? Math.hypot(q.x - at.x, q.y - at.y) : Infinity;
      if (k < d) { d = k; best = s; }
    }
    return best;
  }
  function take(x: number, s: number): void {
    touched = follows = true;
    held = { m: s - feed.x, x, s, v: 0 };
    feed.to = feed.x; feed.v = 0;
    press.to = 1;
    tug.classList.add('is-known');
  }
  function pull(at: At): void {
    if (!held || !lens) return;
    held.s = nearest(at, held.x, held.s, 4);
    feed.x = feed.to = held.s - held.m;
  }
  function release(): void {
    if (!held) return;
    const v = still.matches ? 0 : clamp(held.v, -26, 26);
    held = null;
    press.to = 0;
    feed.v = v;
    feed.to = feed.x + (2 * v) / 2.7;
  }
  const press = new Spring(0, 0, 10), dent = new Spring(0, 0, 12), dentX = new Spring(0, 0, 14), dentS = new Spring(8, 8, 14), lit = new Spring(0, 0, 8);
  let onRoller = false, mouse = true;
  // 手指在纸面上竖滑是滚动页面，不拖纸；触屏用拉手拖。捕获阶段先于 reach 的窗口监听
  stage.addEventListener('pointerdown', e => { mouse = e.pointerType === 'mouse'; }, true);
  reach('made', {
    over(at) {
      if (!at || !lens) { dent.to = lit.to = 0; return; }
      const { from, dir } = rayAt(lens, view, at.x, at.y), hit = studio.touch(from, dir);
      onRoller = studio.atRollers(from, dir);
      lit.to = onRoller ? 1 : 0;
      dent.to = hit && !onRoller ? 1 : 0;
      if (hit) { if (dent.x < 0.02) { dentS.x = hit.s; dentX.x = hit.x; } dentS.to = hit.s; dentX.to = hit.x; }
      return onRoller || !!hit;
    },
    grab(at) {
      if (!lens) return false;
      const { from, dir } = rayAt(lens, view, at.x, at.y);
      if ((onRoller = studio.atRollers(from, dir))) return true;
      const hit = mouse ? studio.touch(from, dir) : null;
      if (hit) take(hit.x, hit.s);
      return !!hit;
    },
    drag(at) { if (!onRoller) pull(at); },
    drop(_, moved) { if (onRoller) { if (!moved) next(); } else release(); },
  });
  tug.addEventListener('pointerdown', e => {
    if (e.button || !lens) return;
    tug.setPointerCapture(e.pointerId);
    const at = { x: e.clientX, y: e.clientY };
    take(HOME.x, nearest(at, HOME.x, home.x, 8));
  });
  tug.addEventListener('pointermove', e => { if (tug.hasPointerCapture(e.pointerId)) { pull({ x: e.clientX, y: e.clientY }); poke(); } });
  tug.addEventListener('lostpointercapture', () => { release(); poke(); });
  const home = new Spring(HOME.s, HOME.s, 7);

  /* ---------- 每帧 ---------- */
  const state: studio.Press = {
    feed: 0, inked: 0, speed: 0, runs: new Float32Array(24), wave: 0, waveAt: 0, touch: [0, 0, 0], hint: [0, 0],
    plate: [0, 0, 1, 0], inkA: [], inkB: [], tone: [0, 0, 0], lit: 0,
  };
  const wave = new Spring(0, 0, 5);
  const shown: [number, number] = [-1, -1];
  const wrap = (x: number) => ((x % PAGE) + PAGE) % PAGE;

  function frame(f: Frame): void {
    // 没人动过手时，往下读的过程就是一次选版：三版依次开印
    if (!touched && !still.matches && f.seen > 0.9) {
      const i = f.p < 0.3 ? 0 : f.p < 0.66 ? 1 : 2;
      if (i !== want) print(i);
    }
    const ticked = Math.min(Math.max(f.now - clock, 0), 0.05);
    clock = f.now;
    if (!held) {
      if (f.seen > 0 && feed.to >= inked - 0.01) { feed.x += IDLE * ticked; feed.to += IDLE * ticked; }
      feed.step(f.dt);
    }
    if (f.dt > 0) speed = (feed.x - was) / f.dt;
    was = feed.x;
    if (held) held.v = mix(held.v, speed, 0.35);
    inked = Math.max(inked, feed.x);
    if (follows) choose(lookAt(READ + SPAN / 2));

    wave.to = still.matches ? 0 : Math.min(0.34, Math.max(0, Math.abs(speed) - 0.5) * 0.028);
    wave.step(f.dt);
    for (const s of [hint, swapT, press, dent, dentS, dentX, lit, ...inkA, ...inkB]) s.step(f.dt);
    if (held) home.x = held.s; else home.step(f.dt);

    state.feed = feed.x; state.inked = inked; state.speed = still.matches ? 0 : speed;
    state.wave = wave.x; state.waveAt = (state.waveAt + speed * f.dt * 1.15) % (20 * Math.PI);
    state.touch = [held ? held.s : dentS.x, held ? held.x : dentX.x, Math.max(0.1 * dent.x, 0.2 * press.x)];
    state.hint = [hinted, hint.x];
    state.plate = [oldPlate.look, runs[0]!.look, swapT.x, wrap(front(oldPlate))];
    state.inkA = inkA.map(s => s.x); state.inkB = inkB.map(s => s.x); state.lit = lit.x;
    state.runs.fill(1e5);
    let from = -1e5, k = 0;
    const tone = [0, 0, 0];
    for (const r of runs) {
      const to = r === runs[runs.length - 1] ? 1e5 : front(r), seen = Math.max(0, Math.min(to, LENGTH) - Math.max(from, 0)) / LENGTH;
      LOOKS[r.look]!.tone.forEach((c, j) => { tone[j]! += c * seen; });
      if (k < 6 && (seen > 0 || !k)) state.runs.set([from, r.look, wrap(front(r)), 0], 4 * k++);
      from = to;
    }
    state.tone = tone;

    // 手机稿：前沿走到哪，就换到哪
    const top = lookAt(READ), edge = runs.slice(0, -1).map(front).find(s => s > READ && s < READ + SPAN), low = edge === undefined ? top : lookAt(edge + 0.01);
    if (shown[0] !== top) { shown[0] = top; over.innerHTML = page(LOOKS[top]!); }
    if (shown[1] !== low) { shown[1] = low; under.innerHTML = page(LOOKS[low]!); }
    over.style.clipPath = edge === undefined ? '' : `inset(0 0 ${(100 - ((edge - READ) / SPAN) * 100).toFixed(1)}% 0)`;
  }
  choose(0);

  /** 把 240 × 466 的平面贴到立牌正面：四角对应求单应矩阵 */
  function pin(q: { x: number; y: number }[]): string {
    const [a, b, c, d] = q as [At, At, At, At], { w, h } = SCREEN;
    const dx1 = b.x - c.x, dx2 = d.x - c.x, dx3 = a.x - b.x + c.x - d.x, dy1 = b.y - c.y, dy2 = d.y - c.y, dy3 = a.y - b.y + c.y - d.y;
    const den = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
    const m = [(b.x - a.x + g * b.x) / w, (b.y - a.y + g * b.y) / w, 0, g / w, (d.x - a.x + k * d.x) / h, (d.y - a.y + k * d.y) / h, 0, k / h, 0, 0, 1, 0, a.x, a.y, 0, 1];
    return `matrix3d(${m.map(v => v.toFixed(6)).join(',')})`;
  }
  function place(s: { lens: Lens }, v: View, seen: number): void {
    lens = s.lens; view = v;
    const o = stage.getBoundingClientRect(), show = ramp(seen, 0.5, 0.95);
    const put = (el: HTMLElement, q: { x: number; y: number } | null) => {
      const on = !!q && q.x > 0 && q.x < v.w && q.y > 60 && q.y < v.h;
      el.style.opacity = on ? show.toFixed(3) : '0';
      el.style.pointerEvents = on && show > 0.5 ? '' : 'none';
      if (q) el.style.transform = `translate(${(q.x - o.left).toFixed(1)}px, ${(q.y - o.top).toFixed(1)}px)`;
    };
    const quad = studio.corners(studio.boardAt(v.w / v.h)).map(c => toScreen(lens!, v, c));
    const whole = quad.every(q => q) ? quad.map(q => ({ x: q!.x - o.left, y: q!.y - o.top })) : null;
    handset.style.opacity = whole ? show.toFixed(3) : '0';
    if (whole) handset.style.transform = pin(whole);
    home.to = v.w < v.h ? HOME.tall : HOME.s;
    const [z, y] = studio.along(home.x);
    put(tug, toScreen(lens, v, [HOME.x, y, z]));
    put(swap, toScreen(lens, v, studio.CHIP));
  }
  return { section: 'made', frame, shot: (p, aspect) => studio.shot(p, aspect, state), post: studio.post, place };
}
