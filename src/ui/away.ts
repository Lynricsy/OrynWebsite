/**
 * 远处的碑就是那条线程：它要你拿主意时，碑光停住、手机亮起；在通知上点一下，光从手机出发，掠过水面把碑重新点亮。
 * 收件箱里其余几件事各是水上的一盏船灯，处理掉就从暮光色变成白。
 * 什么时候停、什么时候续上由定时器决定，没有画布时也照常走完；画面只负责追上这些状态。
 */
import type { Shot } from '../world/engine';
import { toScreen } from '../world/lens';
import * as train from '../world/realms/train';
import type { Vec3, View } from '../world/state';
import { $, Spring, clamp, mix, poke, ramp, still, type Play } from './dom';
import { reach, type At } from './reach';

type Kind = 'you' | 'bad' | 'done' | 'run';
const KIND: Record<Kind, string> = { you: '等你处理', bad: '出错', done: '已完成未读', run: '运行中' };
const ORDER: Kind[] = ['you', 'bad', 'done', 'run'];
/** 每个选项写明点下去以后它在做什么；null 表示看过就不再列出 */
interface Item { kind: Kind; title: string; text: string; acts: { label: string; then: string | null }[] }
const TOKEN = 0;
const ITEMS: readonly Item[] = [
  { kind: 'you', title: '并发唤醒时的旧令牌', text: '要清掉测试环境里 7 个旧令牌，再从头跑一遍 8 台，允许吗？', acts: [{ label: '允许', then: '清掉旧令牌，重跑 8 台' }, { label: '拒绝', then: '另建一套测试环境' }] },
  { kind: 'you', title: '升级 Go 1.27', text: '有 2 个依赖还没适配 1.27，怎么办？', acts: [{ label: '等它们发版', then: '先升级其余部分' }, { label: '换掉这 2 个', then: '在换 2 个依赖' }] },
  { kind: 'bad', title: '验证 Android 推送', text: '拉不到模拟器的镜像，停在了第一步。', acts: [{ label: '进线程重试', then: '在重新拉镜像' }] },
  { kind: 'done', title: '修 git 代理的 403', text: '令牌在重定向后丢了。已修好，测试通过。', acts: [{ label: '点开看看', then: null }] },
  { kind: 'run', title: '重写接口文档', text: '在补错误码那一节', acts: [] },
];
const WORK = '你的 Agent 在验证并发唤醒。<span class="far">远处那束光就是它，亮着就是在干活。</span>';
/** 光从手机到碑脚的秒数 */
const FLIGHT = 1.7;
const span = (s: number): string => (s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${s % 60} 秒`);
const WIPES = 20, STEP = 0.025, HAND = 0.042;

interface Row { el: HTMLElement; state: HTMLElement; text: HTMLElement; body: HTMLElement; kind: Kind; note: string; gone: boolean }

export function mountAway(): Play {
  const section = $('#away'), phone = $('#away-phone'), lock = $('.lock', phone), ping = $('.ping', phone), acts = $('.acts', ping), sent = $('.sent', ping), unlock = $<HTMLButtonElement>('.open', phone);
  const inbox = $('.inbox', phone), list = $('ol', inbox), total = $('h3 b', inbox), badge = $('b', unlock);
  const say = $('#away-say'), again = $<HTMLButtonElement>('#away-again'), wipe = $<HTMLButtonElement>('#away-wipe'), head = $('.head', section), ride = $('.ride', section);

  const rows = ITEMS.map((item, i): Row => {
    const el = document.createElement('li');
    el.innerHTML = `<button type="button" class="item" aria-expanded="false"><b>${item.title}</b><i></i></button><div class="body"><p></p>${item.acts.length ? `<div class="acts">${item.acts.map((a, k) => `<button type="button" class="btn small${item.kind === 'you' && !k ? ' call' : ' ghost'}" data-k="${k}">${a.label}</button>`).join('')}</div>` : ''}</div>`;
    const r: Row = { el, state: $('i', el), text: $('.body p', el), body: $('.body', el), kind: item.kind, note: item.text, gone: false };
    $('.item', el).addEventListener('click', () => { opened = opened === i ? -1 : i; paint(); });
    el.querySelectorAll<HTMLButtonElement>('[data-k]').forEach(b => b.addEventListener('click', () => {
      const { then } = item.acts[Number(b.dataset['k'])]!;
      if (i === TOKEN) answer(b.dataset['k'] === '0'); else settle(i, then);
      focusNext();
    }));
    for (const [on, off] of [['pointerenter', 'pointerleave'], ['focusin', 'focusout']] as const) {
      el.addEventListener(on, () => { hot = i; poke(); });
      el.addEventListener(off, () => { hot = -1; poke(); });
    }
    return r;
  });

  /* ---------- 这条线程走到哪了 ---------- */
  type Step = 'work' | 'ask' | 'sent' | 'yes' | 'no';
  let step: Step = 'work', begun = false, timer = 0, tick = 0, askedAt = 0, waited = 0, opened = -1, hot = -1, inside = false;
  const after = (ms: number, then: () => void): void => { clearTimeout(timer); timer = window.setTimeout(then, ms); };
  const pending = (): number => rows.filter(r => !r.gone && r.kind !== 'run').length;

  function settle(i: number, then: string | null): void {
    const r = rows[i]!;
    if (then === null) r.gone = true;
    else { r.kind = 'run'; r.note = then; }
    if (opened === i) opened = rows.findIndex((q, k) => !q.gone && q.kind !== 'run' && k !== i);
    if (!pending() && step !== 'sent') say.textContent = '都处理完了，没有事在等你。';
    paint();
  }
  function ask(): void {
    step = 'ask'; askedAt = performance.now(); Object.assign(rows[TOKEN]!, { kind: 'you', note: ITEMS[TOKEN]!.text });
    core.live.to = 0.34; core.hi.to = 0.075; core.lo.to = 0; core.dusk.to = 1; road.live.to = 0; pace.to = 0; flash.x = 1;
    say.innerHTML = '它停了，在等你一句话。<span aria-hidden="true"></span>';
    const wait = (): void => { waited = Math.max(1, Math.round((performance.now() - askedAt) / 1000)); $('span', say).textContent = `已经等了 ${span(waited)}`; };
    clearInterval(tick); tick = window.setInterval(wait, 1000);
    if (inside) opened = TOKEN;
    paint();
  }
  function answer(yes: boolean): void {
    if (step !== 'ask') return;
    clearInterval(tick);
    waited = Math.max(1, Math.round((performance.now() - askedAt) / 1000));
    step = 'sent'; flight = 0; tone = yes ? [1, 0.93, 0.8] : [1, 0.42, 0.14];
    bend.x = bend.to = 0; road.live.x = road.live.to = 0;
    sent.textContent = '正在提交…';
    say.textContent = '一句话，正送过去。';
    settle(TOKEN, ITEMS[TOKEN]!.acts[yes ? 0 : 1]!.then);
    after(still.matches ? 0 : FLIGHT * 1000, () => land(yes));
  }
  function land(yes: boolean): void {
    step = yes ? 'yes' : 'no'; flight = 1; ring = 0;
    sent.textContent = `已作答：${yes ? '允许' : '拒绝'}`;
    core.dusk.to = 0; core.hi.to = 1; core.lo.to = 0; core.live.to = 1; core.live.v = 9;
    if (!yes) { core.lo.x = 0.97; core.hi.x = 1; bend.to = 1; }
    road.live.to = 1; pace.to = 1;
    say.textContent = yes ? `放行了，它接着跑。只停了 ${span(waited)}，没等到明早。` : '它没动那 7 个旧令牌，换了个办法：另建一套测试环境，接着跑。';
    paint();
    after(4000, () => { ping.hidden = true; if (!pending()) say.textContent = '都处理完了，没有事在等你。'; paint(); });
  }
  function reset(): void {
    clearTimeout(timer); clearInterval(tick);
    step = 'work'; opened = -1; flight = 1;
    rows.forEach((r, i) => { r.kind = ITEMS[i]!.kind; r.note = ITEMS[i]!.text; r.gone = false; });
    Object.assign(rows[TOKEN]!, { kind: 'run', note: '在验证并发唤醒' });
    core.live.to = core.hi.to = road.live.to = pace.to = 1; core.lo.to = core.dusk.to = bend.to = 0;
    sent.textContent = ''; say.innerHTML = WORK;
    enter(false);
  }
  /** 先让人看清它在干活，再让它停下来 */
  function start(): void { reset(); after(2600, ask); }
  function enter(on: boolean): void {
    inside = on;
    if (on && opened < 0) opened = rows.findIndex(r => !r.gone && r.kind !== 'run');
    paint();
  }
  function focusNext(): void {
    const next = opened >= 0 ? rows[opened]!.body.querySelector<HTMLElement>('button') : null;
    (next ?? (again.hidden ? $('h3', inbox) : again)).focus({ preventScroll: true });
  }
  function paint(): void {
    const n = pending();
    lock.hidden = inside; inbox.hidden = !inside;
    ping.hidden = step === 'work' || (step !== 'ask' && ping.hidden);
    ping.dataset['s'] = step;
    acts.hidden = step !== 'ask';
    section.classList.toggle('is-answered', step === 'yes' || step === 'no');
    badge.textContent = total.textContent = n ? String(n) : '';
    if (inside && !n) total.textContent = '都处理了';
    again.hidden = step !== 'yes' && step !== 'no';

    // 按紧急程度重排；换了位置的那几行滑过去，而不是跳过去
    const was = rows.map(r => r.el.offsetTop);
    const sorted = rows.filter(r => !r.gone).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    if (sorted.some((r, i) => list.children[i] !== r.el) || list.children.length !== sorted.length) list.replaceChildren(...sorted.map(r => r.el));
    rows.forEach((r, i) => {
      const on = opened === i && r.kind !== 'run';
      r.el.dataset['kind'] = r.kind;
      r.state.textContent = KIND[r.kind];
      r.text.textContent = r.note;
      r.el.classList.toggle('is-open', on);
      const row = $<HTMLButtonElement>('.item', r.el), bar = r.body.querySelector<HTMLElement>('.acts');
      row.setAttribute('aria-expanded', String(on));
      row.disabled = r.kind === 'run';
      r.body.hidden = !on && r.kind !== 'run';
      if (bar) bar.hidden = !on;
    });
    if (inside && !still.matches) sorted.forEach(r => {
      const d = was[rows.indexOf(r)]! - r.el.offsetTop;
      if (d) r.el.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
    poke();
  }

  /* ---------- 画面追着状态走 ---------- */
  const core = { live: new Spring(1, 1, 4), lo: new Spring(0, 0, 2.6), hi: new Spring(1, 1, 3), dusk: new Spring(0, 0, 5) };
  const road = { live: new Spring(1, 1, 3.4) }, bend = new Spring(0, 0, 2), pace = new Spring(1, 1, 3), calm = new Spring(0, 0, 1.3), screen = new Spring(0.3, 0.3, 7), flash = new Spring(0, 0, 2.4), lift = new Spring(0, 0, 6);
  const lamps = [0, 1, 2, 3].map(() => ({ glow: new Spring(1, 1, 6), dusk: new Spring(1, 1, 3) }));
  let flight = 1, ring = 9, phase = 0, now = 0, tone: Vec3 = [1, 1, 1], leaving = 0;
  let site: train.Site | null = null, view: View | null = null, last: Shot | null = null;
  const lamp = new Float32Array(16), hands = new Float32Array(WIPES * 4);
  const smears = Array.from({ length: WIPES }, () => ({ x: 9, y: 9, at: -1e9 }));
  let nextSmear = 0, sweep = 1, trail: [number, number] | null = null;

  /** 每帧只在 frame 里量一次版面 */
  function measure(): void {
    const w = document.documentElement.clientWidth, h = innerHeight;
    if (!site || view?.w !== w || view.h !== h) {
      view = { w, h }; site = train.survey(view);
      phone.style.width = `${site.w.toFixed(1)}px`; phone.style.height = `${site.h.toFixed(1)}px`;
      phone.style.setProperty('--seen', `${site.seen.toFixed(0)}px`);
    }
  }
  function smear(x: number, y: number): void {
    Object.assign(smears[nextSmear]!, { x, y, at: now });
    nextSmear = (nextSmear + 1) % WIPES;
  }
  /** 沿着手划过的路线，每隔一段印一个掌印 */
  function rub(to: [number, number]): void {
    const from = trail ?? to, n = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / STEP));
    if (trail && n < 2 && Math.hypot(to[0] - from[0], to[1] - from[1]) < STEP * 0.6) return;
    for (let i = 1; i <= Math.min(n, WIPES); i++) smear(mix(from[0], to[0], i / n), mix(from[1], to[1], i / n));
    trail = to;
  }
  /** 你点出去的光此刻在哪：先离开屏幕穿过玻璃，再贴着水面加速奔向碑脚 */
  function pulseAt(s: train.Site, u: number): Vec3 {
    const go = ramp(u, 0.1, 1), far = 30 * (2560 / 30) ** go, out = clamp(u / 0.16), at = s.rest.at, base = Math.hypot(s.mono[0], s.mono[2]);
    const side = (1 - go) ** 2, line: Vec3 = [s.mono[0] / base * far + 6 * side, -train.SEA + 1.6 + 14 * (1 - ramp(u, 0.1, 0.42)), s.mono[2] / base * far];
    if (u < 0.1) return [mix(at[0], line[0] * 0.013, out), mix(at[1] + 0.04, -0.05, out), mix(at[2], -0.41, out)];
    return line;
  }

  unlock.addEventListener('click', () => { enter(true); $('h3', inbox).focus({ preventScroll: true }); });
  acts.addEventListener('click', e => { const b = (e.target as Element).closest('button'); if (b) { answer(b.dataset['yes'] === '1'); unlock.focus({ preventScroll: true }); } });
  again.addEventListener('click', () => { start(); unlock.focus({ preventScroll: true }); });
  wipe.addEventListener('click', () => {
    trail = null; sweep = 0;
    if (still.matches) sweepTo(sweep = 1, true);
    poke();
  });
  function sweepTo(k: number, whole = false): void {
    if (!site) return;
    const [cx, cy, rx, ry] = site.values['clear'] as number[];
    for (let i = whole ? 0 : k; i <= k; i += 0.05) rub([cx! + rx! * (2.7 * i - 1.8), cy! + ry! * (0.12 + 0.3 * Math.sin(i * 8))]);
  }

  new IntersectionObserver((e, io) => { if (e.some(x => x.isIntersecting) && !begun) { begun = true; io.disconnect(); start(); } }, { threshold: 0.6 }).observe($('.clock', lock));
  measure(); reset();

  /* ---------- 直接上手：在窗上横着擦，或点一盏船灯 ---------- */
  function boat(at: At): number {
    if (!last || !view || !site || leaving > 0.05) return -1;
    return site.boats.findIndex(b => { const c = toScreen(last!.lens, view!, b); return c !== null && Math.hypot(c.x - at.x, c.y - at.y) < 24; });
  }
  reach('away', {
    over: at => { const k = at ? boat(at) : -1; hot = k < 0 ? -1 : k + 1; return k >= 0 || (at !== null && last !== null && leaving < 0.05); },
    grab: () => { trail = null; return last !== null && leaving < 0.05; },
    drag: at => { const g = last && view && train.glassAt(last.lens, view, at.x, at.y); if (g) rub(g); },
    drop: (at, moved) => {
      const k = moved ? -1 : boat(at);
      trail = null;
      if (k < 0) return;
      if (rows[k + 1]!.kind !== 'run' && !rows[k + 1]!.gone) opened = k + 1;
      enter(true);
    },
  });

  return {
    section: 'away',
    frame: f => {
      now = f.now;
      measure();
      if (still.matches) { ring = 9; if (step === 'sent') flight = 1; }
      else {
        if (step === 'sent' && flight < 1) { flight = Math.min(1, flight + f.dt / FLIGHT); poke(); }
        if (ring < 4) { ring += f.dt; poke(); }
        if (sweep < 1) { sweep = Math.min(1, sweep + f.dt / 0.7); sweepTo(sweep); poke(); }
        phase = (phase + f.dt * 0.62 * pace.x) % 1000;
      }
      screen.to = step === 'work' ? 0.34 : 1; lift.to = inside ? 1 : 0; calm.to = begun && !pending() && step !== 'work' && step !== 'sent' ? 1 : 0;
      lamps.forEach((l, i) => {
        const r = rows[i + 1]!, waits = !r.gone && r.kind !== 'run';
        l.dusk.to = waits ? 1 : 0; l.glow.to = (waits ? 1 : 0.62) * (hot === i + 1 ? 2.4 : 1);
        l.glow.step(f.dt); l.dusk.step(f.dt);
      });
      for (const s of [core.live, core.lo, core.hi, core.dusk, road.live, bend, pace, calm, screen, flash, lift]) s.step(f.dt);
    },
    shot: (p, aspect) => {
      const s = site!, shot = train.shot(p, aspect, s), pose = train.between(s.rest, s.held, lift.x), light = train.dawn(p);
      const u = flight, flying = step === 'sent' && u < 1, at = pulseAt(s, u), base = Math.hypot(s.mono[0], s.mono[2]), d = Math.hypot(at[0], at[2]);
      const front = flying ? 1 - clamp(Math.log(base / Math.max(d, 1)) / Math.log(0.55 * base / train.SEA)) : 1;
      lamps.forEach((l, i) => lamp.set([s.boats[i]![0], s.boats[i]![2], l.glow.x * (1 - 0.8 * light), l.dusk.x], i * 4));
      smears.forEach((m, i) => hands.set([m.x, m.y, HAND, 1 - ramp(now - m.at, 9, 16)], i * 4));
      const hidden = pose.at[2] > shot.lens.pos[2] - 0.06;
      shot.values = {
        ...shot.values, lamp, wipe: hands,
        core: [core.live.x, core.lo.x, core.hi.x, core.dusk.x],
        road: [Math.max(road.live.x, flying ? 0.8 : 0), phase, bend.x, front],
        pulse: [...at, flying ? 1 - 0.4 * ramp(u, 0.1, 0.3) : 0], tone,
        ring: [ring * 620, step === 'yes' ? 1.5 * Math.exp(-ring * 1.1) * ramp(ring, 0, 0.12) : 0],
        air: [light, calm.x * (1 - light), (1 - light) ** 4 * (1 - 0.9 * calm.x), now % 3600 * 34],
        phone: hidden ? [0, 0, 99] : pose.at, pose: [...pose.right, ...pose.up, ...pose.face], lit: [screen.x, flash.x, s.size],
      };
      return last = shot;
    },
    post: p => { const b = train.post(p); return { ...b, exposure: b.exposure! * (1 + 0.12 * calm.x) }; },
    place: (shot, v, seen) => {
      const s = site!, stage = phone.offsetParent!.getBoundingClientRect(), t = train.onScreen(train.between(s.rest, s.held, lift.x), s, shot.lens, v, stage.left, stage.top);
      leaving = clamp(-shot.lens.pos[2] / 0.2);
      const show = t ? ramp(seen, 0.35, 1) * (1 - leaving) : 0;
      phone.style.opacity = show.toFixed(3);
      phone.classList.toggle('is-away', show < 0.5);
      // 镜头穿出车窗之后，字不留在海面上
      const gone = ramp(leaving, 0.15, 1);
      for (const el of [head, ride]) { el.style.opacity = (1 - gone).toFixed(3); el.classList.toggle('is-away', gone > 0.9); }
      if (t) phone.style.transform = t;
    },
  };
}
