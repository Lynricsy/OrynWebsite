/**
 * 工具卡与测试竖井是同一次执行：滚动就是执行进度，往回滚，卡片与八座舱一起倒着走。
 * 所有时刻都写在这一张时间表里（章节进度 0..1），DOM 与画面各自从它取值。
 */
import * as rig from '../world/realms/rig';
import type { Lens } from '../world/engine';
import { rayAt, toScreen } from '../world/lens';
import type { View } from '../world/state';
import { $, Spring, clamp, poke, ramp, still, type Frame, type Play } from './dom';
import { reach, type At } from './reach';

interface Round { n: number; from: number; to: number; pass: boolean; time?: string; note?: string }
const ROUNDS: Round[] = [
  { n: 1, from: 0.05, to: 0.12, pass: true, time: '1.84s' },
  { n: 2, from: 0.13, to: 0.2, pass: true, time: '2.61s' },
  { n: 4, from: 0.21, to: 0.29, pass: true, time: '3.37s' },
  { n: 8, from: 0.3, to: 0.4, pass: false, note: '第 8 台唤醒时，令牌仍是第 7 代' },
];
const AGAIN: Round = { n: 8, from: 0.77, to: 0.88, pass: true, time: '3.92s' };
/** 改动逐行写入的时刻：先持锁，再换令牌，最后启动 */
const EDIT = { open: 0.5, old: 0.52, lock: 0.56, rotate: 0.6, spawn: 0.65, done: 0.69 };
const LAST = rig.COUNT - 1;
/** 第 8 座的令牌环偏了一格半：槽口被环身挡住 */
const OFF = 0.62;

const line = (r: Round): string => `${r.pass ? 'PASS' : 'FAIL'}  vms=${r.n}  ${r.time ?? r.note}`;
const row = (r: Round): string => `<button type="button" class="row${r.pass ? '' : ' bad'}" data-n="${r.n}" aria-pressed="false">${line(r)}</button>`;

export function mountRun(): Play {
  const host = $('#run'), stage = $('#steps .stage'), pods = $('#pods'), tag = $('#pod-tag'), tip = $('#pods-tip');
  host.innerHTML = `
    <article class="card" data-card="0"><header><b>bash</b><span>从 1 台加到 8 台，并发唤醒</span><em></em></header>
      <div class="body"><div class="code">
        <button type="button" class="ln" data-n="0" aria-pressed="false"><code><k>cd</k> internal/provider/fc</code></button>
        <button type="button" class="ln" data-n="now" aria-pressed="false"><code><k>for</k> n <k>in</k> [1, 2, 4, 8]:</code><var></var></button>
        <button type="button" class="ln" data-n="now" aria-pressed="false"><code>  go test <s>-race -run</s> TestConcurrentResume <s>-args -vms=</s>{n}</code></button>
      </div><div class="out">${ROUNDS.map(row).join('')}</div></div></article>
    <article class="card" data-card="1"><header><b>edit</b><span>先换令牌再启动，整段持锁</span><em></em></header>
      <div class="body"><div class="code diff">
        <div class="ln"><code>func (p *Provider) resume(ctx, id) error {</code></div>
        <button type="button" class="hunk" data-m="-" aria-pressed="false" aria-label="改之前：先启动，再换令牌。看第 8 座变回原样"><span class="ln">    p.spawn(ctx, id)</span><span class="ln">    return p.rotateToken(id)</span></button>
        <button type="button" class="hunk" data-m="+" aria-pressed="false" aria-label="改之后：持锁，先换令牌，再启动。看第 8 座对准"><span class="ln">    p.mu.Lock(id); defer p.mu.Unlock(id)</span><span class="ln">    p.rotateToken(id)</span><span class="ln">    return p.spawn(ctx, id)</span></button>
      </div></div></article>
    <article class="card" data-card="2"><header><b>bash</b><span>再跑一遍 8 台</span><em></em></header>
      <div class="body"><div class="out">${row(AGAIN)}</div></div></article>`;
  const cards = [...host.querySelectorAll<HTMLElement>('.card')];
  const code = [...cards[0]!.querySelectorAll<HTMLElement>('.ln')];
  const count = code[1]!.querySelector('var')!;
  const outs = [...host.querySelectorAll<HTMLButtonElement>('.row')];
  const diff = [...cards[1]!.querySelectorAll<HTMLElement>('.ln')];
  const hunks = [...cards[1]!.querySelectorAll<HTMLButtonElement>('.hunk')];
  const rows = [...host.querySelectorAll<HTMLButtonElement>('button')];
  pods.innerHTML = Array.from({ length: rig.COUNT }, (_, k) => `<button type="button" tabindex="${k ? -1 : 0}" aria-pressed="false"><b>${k + 1}</b></button>`).join('');
  const seats = [...pods.querySelectorAll<HTMLButtonElement>('button')];
  const [tagName, tagState, tagToken] = ['b', 'span', 'i'].map(q => $(q, tag)) as [HTMLElement, HTMLElement, HTMLElement];
  const tagHelp = $('p', tag), tagAct = $('button', tag);

  /* ---------- 状态 ---------- */
  type Aim = { row: HTMLButtonElement } | { pod: number };
  /** 指着的、键盘停着的、点住的；前者优先 */
  let hover: Aim | null = null, focus: Aim | null = null, pin: Aim | null = null;
  /** 令牌环的手动位置：0 = 第 7 代，1 = 第 8 代；null 时由执行进度决定 */
  let hand: number | null = null, held = false, turning = false;
  /** 点住时的执行进度：执行往前走了一轮，点住的就放开 */
  let pinAt = 0;
  let s = 0, key = '', shown = -2;
  let lens: Lens | null = null, view: View | null = null;
  const spots = seats.map(() => new Spring(0, 0, 10));
  const fix = new Spring(0, 0, 9), look = new Spring(0, 0, 4.2);
  const rigState: rig.Rig = { pods: seats.map(() => ({ power: 0, turn: 0, grip: 1, spot: 0, bad: 0 })), gain: 1, blaze: 0, alarm: 0, look: 0 };

  const round = (): Round | undefined => s >= AGAIN.from ? AGAIN : s >= EDIT.open ? undefined : ROUNDS.findLast(r => s >= r.from);
  /** 这座舱最近一次跑在哪一轮 */
  const lastRun = (k: number): Round | undefined => s >= AGAIN.from ? AGAIN : ROUNDS.findLast(r => s >= r.from && r.n > k);
  /** 这一行说的是前几座舱 */
  const extent = (r: HTMLButtonElement): number => r.dataset['n'] === 'now' ? round()?.n ?? 8 : r.dataset['n'] === '0' ? 8 : Number(r.dataset['n']);
  const aimed = (a: Aim | null, k: number): boolean => !a ? false : 'pod' in a ? a.pod === k : a.row.dataset['m'] ? k === LAST : k < extent(a.row);

  const scrollToStep = (at: number): void => {
    const r = stage.parentElement!.getBoundingClientRect();
    scrollTo({ top: r.top + scrollY + (r.height - innerHeight) * at, behavior: still.matches ? 'instant' : 'smooth' });
  };
  /** 把第 8 座拧到第 8 代：代码随之写完 */
  const repair = (): void => { hand = 1; pin = null; if (s < EDIT.done) scrollToStep(EDIT.done + 0.015); poke(); };
  const broken = (): boolean => s >= ROUNDS[3]!.to - 0.02 && fix.to < 0.5;

  for (const r of rows) {
    const me = { row: r };
    r.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { hover = me; poke(); } });
    r.addEventListener('pointerleave', () => { if (hover === me) { hover = null; poke(); } });
    r.addEventListener('focus', () => { if (r.matches(':focus-visible')) focus = me; });
    r.addEventListener('blur', () => { focus = null; });
    r.addEventListener('click', () => { pin = pin && 'row' in pin && pin.row === r ? null : me; pinAt = s; });
  }
  const choose = (k: number): void => { pin = pin && 'pod' in pin && pin.pod === k ? null : { pod: k }; pinAt = s; };
  seats.forEach((b, k) => {
    b.addEventListener('focus', () => { focus = { pod: k }; seats.forEach((o, j) => { o.tabIndex = j === k ? 0 : -1; }); poke(); });
    b.addEventListener('blur', () => { focus = null; poke(); });
    b.addEventListener('click', () => choose(k));
  });
  pods.addEventListener('keydown', e => {
    const k = seats.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowRight' ? k + 1 : e.key === 'ArrowLeft' ? k - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? LAST : -1;
    if (k < 0 || !seats[to]) return;
    e.preventDefault();
    seats[to]!.focus({ preventScroll: true });
  });
  tagAct.addEventListener('click', repair);

  /* ---------- 伸手进场景 ---------- */
  const hit = (at: At): { pod: number; ring: boolean } | null => {
    if (!lens || !view) return null;
    const { from, dir } = rayAt(lens, view, at.x, at.y), a = dir[0] ** 2 + dir[2] ** 2;
    let best = Infinity, found: { pod: number; ring: boolean } | null = null;
    rig.SITES.forEach((p, k) => {
      const ex = from[0] - p.x, ez = from[2] - p.z, t = -(ex * dir[0] + ez * dir[2]) / a;
      if (t < 0 || t > best) return;
      const y = from[1] + dir[1] * t, wide = Math.max(rig.VESSEL.r, (24 * t) / (view!.h * lens!.focal));
      if (Math.hypot(ex + dir[0] * t, ez + dir[2] * t) > wide || y < -0.3 || y > rig.VESSEL.top + 0.3) return;
      best = t;
      found = { pod: k, ring: Math.abs(y - rig.VESSEL.ring) < 0.55 };
    });
    return found;
  };
  /** 环转到位要在屏幕上走多少像素：手指与环面一比一 */
  let throwPx = 60;
  let from = 0, base = 0, lastX = 0, lastAt = 0, speed = 0;
  reach('steps', {
    over(at) {
      const h = at && hit(at);
      hover = h ? { pod: h.pod } : null;
      return at !== null;
    },
    grab(at) {
      if (!lens || document.elementFromPoint(at.x, at.y)?.closest('.head h2, .head p')) return false;
      const h = hit(at);
      held = true;
      turning = !!h && h.pod === LAST && h.ring && broken();
      from = lastX = at.x; base = turning ? fix.x : look.x; speed = 0; lastAt = performance.now();
      return true;
    },
    drag(at) {
      if (turning) { hand = clamp(base + (from - at.x) / throwPx); return; }
      const now = performance.now(), want = base + ((at.x - from) / view!.w) * 1.5;
      look.to = look.x = 0.62 * Math.tanh(want / 0.62);
      const dt = Math.max(now - lastAt, 1) / 1000;
      speed += (((at.x - lastX) / view!.w) * 1.5 / dt - speed) * Math.min(1, dt * 18);
      lastX = at.x; lastAt = now;
      tip.dataset['done'] = '1';
    },
    drop(at, moved) {
      if (!moved) {
        const h = hit(at);
        if (h) { choose(h.pod); tip.dataset['done'] = '1'; } else pin = null;
      }
      if (turning && moved) { if ((hand ?? 0) > 0.5) repair(); else hand = null; }
      held = turning = false;
      // 带着松手时的速度回到构图
      look.v = moved && performance.now() - lastAt < 80 ? clamp(speed, -2.5, 2.5) : 0;
    },
  });

  /* ---------- 每帧 ---------- */
  const mark = (c: HTMLElement, state: string, em: string): void => { if (c.dataset['s'] !== state) c.dataset['s'] = state; const e = c.querySelector('em')!; if (e.textContent !== em) e.textContent = em; };
  function write(): void {
    const now = round(), done = ROUNDS.filter(r => s >= r.to), failed = done.length === ROUNDS.length;
    const at = s < 0.03 ? 0 : s < ROUNDS[0]!.from ? 1 : 2;
    code.forEach((l, i) => { l.dataset['s'] = failed ? (i === 2 ? 'fail' : 'done') : i === at ? 'now' : i < at ? 'done' : 'wait'; });
    count.textContent = at ? `n = ${failed ? 8 : now?.n ?? 1}` : '';
    outs.forEach((o, i) => o.classList.toggle('in', s >= (ROUNDS[i] ?? AGAIN).to));
    mark(cards[0]!, s < EDIT.open ? 'open' : 'shut', failed ? '失败' : '运行中');
    cards[0]!.classList.toggle('is-bad', failed);
    mark(cards[1]!, s < EDIT.open ? 'none' : s < AGAIN.from - 0.03 ? 'open' : 'shut', s < EDIT.done ? '写入中' : '+3 -2');
    [EDIT.open, EDIT.old, EDIT.old, EDIT.lock, EDIT.rotate, EDIT.spawn].forEach((t, i) => diff[i]!.classList.toggle('in', s >= t));
    hunks.forEach((h, i) => { h.disabled = s < (i ? EDIT.spawn : EDIT.old); });
    mark(cards[2]!, s < AGAIN.from - 0.03 ? 'none' : 'open', s < AGAIN.to ? '运行中' : '通过');
    cards[2]!.classList.toggle('is-good', s >= AGAIN.to);
    cards.forEach(c => { c.querySelector<HTMLElement>('.body')!.inert = c.dataset['s'] !== 'open'; });
  }
  function describe(k: number): [string, string] {
    const r = lastRun(k), token = k < LAST || fix.to > 0.5 ? '令牌第 8 代' : '令牌第 7 代，应为第 8 代';
    if (s >= EDIT.open && s < AGAIN.from) return [k < LAST ? '待机，等再跑一遍' : fix.to > 0.5 ? s < EDIT.done && hand === null ? '正在换令牌' : '待机，锁已合上' : 'FAIL  vms=8', token];
    if (!r) return [`待机，等 vms=${ROUNDS.find(q => q.n > k)!.n}`, token];
    if (s < r.to) return [`唤醒中  vms=${r.n}`, token];
    return [r.pass ? `PASS  vms=${r.n}  ${r.time}` : k < LAST ? '已唤醒，本轮卡在第 8 座' : `FAIL  vms=${r.n}`, token];
  }

  const frame = (f: Frame): void => {
    s = clamp(f.lag);
    if (pin && Math.abs(s - pinAt) > 0.09) pin = null;
    // 悬停或停在「改之前 / 改之后」上：第 8 座跟着变回去、换过来
    const at = hover ?? focus ?? pin;
    const look_ = at && 'row' in at && !at.row.disabled ? at.row.dataset['m'] : undefined;
    if (hand === 1 && (s >= EDIT.done || s < ROUNDS[3]!.from)) hand = null;
    fix.to = look_ && s < AGAIN.from - 0.03 ? Number(look_ === '+') : hand ?? ramp(s, EDIT.rotate, EDIT.rotate + 0.04);
    if (turning) fix.x = fix.to;
    fix.step(f.dt);
    // 键盘走到哪座舱，视角就朝它偏一点
    if (!held) look.to = focus && 'pod' in focus ? (3.5 - focus.pod) * 0.06 : 0;
    rigState.look = look.step(f.dt);

    const down = ramp(s, EDIT.open - 0.02, EDIT.open + 0.04), tried = ramp(s, ROUNDS[3]!.to - 0.035, ROUNDS[3]!.to - 0.005);
    const bad = tried * (1 - clamp(fix.x));
    rigState.pods.forEach((p, k) => {
      const r = ROUNDS.find(q => q.n > k)!, late = (k - (r.n === 1 ? 0 : r.n / 2)) * 0.004;
      const run = clamp((s - r.from - late) / (r.to - r.from - 0.012)), again = clamp((s - AGAIN.from - k * 0.002) / (AGAIN.to - AGAIN.from - 0.016));
      p.power = Math.max(k < LAST ? run * (1 - down) : Math.min(run * 0.8, 0.6) * (1 - ramp(s, EDIT.spawn, EDIT.done)), again);
      p.turn = k < LAST ? 0 : OFF * (1 - fix.x);
      p.grip = k < LAST ? 1 : Math.max(ramp(s, EDIT.lock, EDIT.lock + 0.035), ramp(fix.x, 0.75, 1));
      p.bad = k < LAST ? 0 : bad;
      spots[k]!.to = Number(aimed(at, k));
      p.spot = spots[k]!.step(f.dt) * (look_ ? 0.3 : 1 - 0.75 * p.bad);
    });
    // 失败的那一下最亮，随后像呼吸一样慢慢起伏
    const blow = ramp(s, 0.375, 0.395) * (1 - ramp(s, 0.4, 0.45));
    rigState.alarm = bad * (1 - 0.6 * down) * (0.9 + 0.8 * blow + 0.12 * Math.sin(f.now * 2.4));
    rigState.gain = 1 - 0.965 * tried * (1 - ramp(s, EDIT.open, AGAIN.from)) + 0.25 * ramp(s, AGAIN.from + 0.05, AGAIN.to);
    rigState.blaze = 0.16 + 0.9 * ramp(s, AGAIN.from + 0.05, AGAIN.to);

    const beat = [ROUNDS.flatMap(r => [r.from, r.to]), Object.values(EDIT), AGAIN.from - 0.03, AGAIN.from, AGAIN.to, 0.03].flat().filter(t => s >= t).length;
    // 没有别的可看时，失败的第 8 座自己亮出牌子
    const pod = at && 'pod' in at ? at.pod : !at && s >= ROUNDS[3]!.to && s < EDIT.done + 0.05 ? LAST : -1;
    const next = `${beat} ${pod} ${fix.to > 0.5} ${rows.findIndex(r => at && 'row' in at && at.row === r)} ${pin && ('pod' in pin ? pin.pod : rows.indexOf(pin.row) + 9)}`;
    if (next === key) return;
    key = next;
    write();
    const on = at && 'pod' in at ? lastRun(at.pod) : undefined;
    // 指着舱时该看哪一行：跑过的看结果，没轮到的看循环，改代码时看它现在按哪一版走
    const lit = !at || 'row' in at ? undefined : s >= EDIT.old && s < AGAIN.from ? hunks[fix.to > 0.5 ? 1 : 0] : on === AGAIN ? outs[4] : on && s >= on.to ? outs[ROUNDS.indexOf(on)] : code[1];
    rows.forEach(r => {
      r.classList.toggle('is-lit', (!!at && 'row' in at && at.row === r) || r === lit);
      r.setAttribute('aria-pressed', String(!!pin && 'row' in pin && pin.row === r));
    });
    seats.forEach((b, k) => {
      const [state, token] = describe(k);
      b.setAttribute('aria-label', `第 ${k + 1} 座，${state}，${token}`);
      b.setAttribute('aria-pressed', String(!!pin && 'pod' in pin && pin.pod === k));
      b.dataset['s'] = k === LAST && broken() ? 'bad' : rigState.pods[k]!.power > 0.5 ? 'on' : '';
    });
    shown = pod;
    tag.hidden = pod < 0;
    if (pod >= 0) {
      const [state, token] = describe(pod);
      tagName.textContent = `第 ${pod + 1} 座`;
      tagState.textContent = state;
      tagToken.textContent = token;
      tag.classList.toggle('is-bad', pod === LAST && broken());
      tagHelp.hidden = tagAct.hidden = !(pod === LAST && broken());
    }
  };

  return {
    section: 'steps', frame,
    // 减少动态效果时停在能同时看到八座舱的机位
    shot: (p, aspect) => rig.shot(still.matches ? rig.REST : p, aspect, rigState),
    post: () => rig.post(rigState),
    place(shot, v, seen) {
      lens = shot.lens; view = v;
      const top = stage.getBoundingClientRect().top;
      rig.SITES.forEach((p, k) => {
        const a = toScreen(shot.lens, v, [p.x, 0, p.z]), b = toScreen(shot.lens, v, [p.x, rig.VESSEL.top, p.z]), el = seats[k]!;
        if (!a || !b) { el.style.visibility = 'hidden'; return; }
        const w = Math.max(44, a.scale * rig.VESSEL.r * 2);
        if (k === LAST) throwPx = OFF * 0.95 * a.scale;
        el.style.cssText = `width:${w.toFixed(1)}px;height:${(a.y - b.y).toFixed(1)}px;transform:translate(${((a.x + b.x) / 2 - w / 2).toFixed(1)}px,${(b.y - top).toFixed(1)}px)`;
        if (k !== shown) return;
        // 牌子立在舱的外侧，不压住舱，也不压住卡片；手机上两侧没有空，放到舱脚下
        const tw = tag.offsetWidth, th = tag.offsetHeight, gap = a.scale * 1.3 + 12, under = v.w < 821;
        const x = clamp(under ? a.x - tw / 2 : a.x + gap + tw + 16 < v.w ? a.x + gap : a.x - gap - tw, 16, v.w - tw - 16);
        const floor = Math.max(...cards.filter(c => c.dataset['s'] !== 'none').map(c => c.getBoundingClientRect()).filter(c => c.left < x + tw && c.right > x).map(c => c.bottom - top + 12), 0);
        const y = clamp(under ? a.y - top + a.scale * 1.2 : b.y - top + (a.y - b.y) * 0.3, Math.min(floor, v.h - th - 16), v.h - th - 16);
        tag.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
        tag.style.opacity = ramp(seen, 0.5, 0.9).toFixed(2);
      });
      stage.style.setProperty('--lit', ramp(seen, 0.7, 1).toFixed(3));
      tip.style.opacity = tip.dataset['done'] || shown >= 0 ? '0' : ramp(seen, 0.6, 1).toFixed(2);
    },
  };
}
