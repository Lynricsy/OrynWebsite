/**
 * 定时任务与天文钟。定好的时间就是指针停的地方：拖指针改时间，改时间指针转过去。
 * 到点时钟锤落下；开跑前的检查是钟口旁的挡杆，没有新提交它就立着，钟锤碰不到钟，机器也就不放出来。
 */
import type { Shot } from '../world/engine';
import { toScreen } from '../world/lens';
import * as tower from '../world/realms/tower';
import type { View } from '../world/state';
import { $, Spring, clamp, mix, poke, ramp, still, type Play } from './dom';
import { reach } from './reach';

const DAY = 1440, WEEK = '一二三四五六日', TAU = 2 * Math.PI;
/** 只留最近几次运行，更早的自动归档 */
const KEEP = 3;
const mod = (x: number, n: number): number => ((x % n) + n) % n;
const two = (n: number): string => String(n).padStart(2, '0');
const clockText = (t: number): string => `${two(Math.floor(mod(t, DAY) / 60))}:${two(mod(t, 60))}`;
const dayOf = (t: number): number => mod(Math.floor(t / DAY), 7);
/** 棘爪：刻度附近走得慢，两格之间一下带过去 */
const detent = (x: number, step: number): number => { const u = x / step; return step * (u - 0.13 * Math.sin(TAU * u)); };

interface Run { id: number; day: number; ran: boolean; y: number; vy: number; z: Spring; roll: Spring; size: Spring; glow: Spring }
type Phase = 'idle' | 'fly' | 'fall';

export function mountSchedule(): Play {
  const section = $('#schedule'), stage = $('.stage', section), week = $('#sc-week'), hint = $('#sc-hint');
  const hour = $<HTMLInputElement>('#sc-h'), minute = $<HTMLInputElement>('#sc-m'), when = $('#sc-days'), cron = $('#sc-cron');
  const check = $<HTMLInputElement>('#sc-check'), news = $('#sc-news'), radios = [...news.children] as HTMLButtonElement[];
  const go = $<HTMLButtonElement>('#sc-go'), upcoming = $('#sc-next'), log = $('#sc-log');
  week.innerHTML = [...WEEK].map((d, i) => `<button type="button" aria-pressed="${i < 5}" aria-label="周${d}">${d}</button>`).join('');
  const plates = [...week.children] as HTMLButtonElement[];

  const days = new Set([0, 1, 2, 3, 4]);
  let at = 540, fresh = true, tried = false;
  // 周三早上九点：连着跑三次就会跨过周末
  const START = 2 * DAY + at;
  /** 手拨与控件用重的弹簧；快进用更慢的一根：起步猛，最后一小时一格一格挨过去 */
  const hand = new Spring(START, START, 6.5), flight = new Spring(START, START, 2.4);
  let time = hand, phase: Phase = 'idle';
  /** 钟停在哪一刻（已吸附到刻度） */
  let stand = START;

  const hammer = new Spring(tower.HAMMER.rest, tower.HAMMER.rest, 5), finger = new Spring(tower.FINGER.down, tower.FINGER.down, 6), jewel = new Spring(0.8, 0.8, 5);
  const waiting = new Spring(0.25, 0.25, 3), lean = new Spring(0, 0, 2), jolt = new Spring(0, 0, 14), today = new Spring(2, 2, 6);
  const touch = [new Spring(0, 0, 10), new Spring(0, 0, 10)] as const, lit = plates.map((_, i) => new Spring(i < 5 ? 1 : 0, i < 5 ? 1 : 0, 7)), warm = plates.map(() => new Spring(0, 0, 10));
  let swing = 0, struck = Infinity, held = false;
  const runs: Run[] = [];
  let serial = 0, hot = -1;

  /* ---------- 定时 ---------- */
  function daysText(): string {
    const d = [...days].sort((a, b) => a - b), s = d.join('');
    if (s === '0123456') return '每天';
    if (s === '01234') return '工作日';
    if (s === '56') return '周末';
    return d.length > 2 && '0123456'.includes(s) ? `周${WEEK[d[0]!]}至周${WEEK[d.at(-1)!]}` : `每周${d.map(i => WEEK[i]).join('、')}`;
  }
  function cronText(): string {
    const d = [...days].map(i => (i + 1) % 7).sort((a, b) => a - b), s = d.join('');
    return `${at % 60} ${Math.floor(at / 60)} * * ${s === '0123456' ? '*' : d.length > 2 && '0123456'.includes(s) ? `${d[0]}-${d.at(-1)}` : d.join(',')}`;
  }
  /** 从钟此刻停的地方往后找，下一次是什么时候 */
  function next(): number {
    const from = Math.floor(stand / DAY);
    for (let d = 0; ; d++) { const t = (from + d) * DAY + at; if (t > stand && days.has(mod(from + d, 7))) return t; }
  }
  function write(): void {
    if (document.activeElement !== hour) hour.value = two(Math.floor(at / 60));
    if (document.activeElement !== minute) minute.value = two(at % 60);
    for (const [el, v] of [[hour, Math.floor(at / 60)], [minute, at % 60]] as const) el.setAttribute('aria-valuenow', String(v));
    when.textContent = daysText();
    cron.textContent = cronText();
    const n = phase === 'idle' ? next() : flight.to;
    upcoming.textContent = `下一次：周${WEEK[dayOf(n)]} ${clockText(n)}`;
    poke();
  }
  /** 打断快进：指针从正在走的位置与速度接着走 */
  function take(): void {
    held = false;
    hammer.to = tower.HAMMER.rest;
    if (phase === 'fly') { hand.x = flight.x; hand.v = flight.v; hand.to = flight.x; time = hand; phase = 'idle'; go.disabled = false; }
    waiting.to = 0.25;
    lean.to = 0;
  }
  function setTime(m: number): void {
    take();
    at = mod(m, DAY);
    hand.to = stand = Math.floor(hand.to / DAY) * DAY + at;
    write();
  }

  /* ---------- 到点 ---------- */
  const instant = (): boolean => still.matches || document.documentElement.classList.contains('no-gl');
  function fly(target: number): void {
    take();
    tried = true;
    if (instant()) { hand.x = hand.to = flight.to = target; outcome(); return; }
    flight.x = hand.x; flight.v = hand.v; flight.to = target;
    time = flight; phase = 'fly';
    go.disabled = true;
    write();
  }
  const passes = (): boolean => !check.checked || fresh;
  function fall(): void { phase = 'fall'; swing = 0; lean.to = 1; poke(); }
  /** 钟锤走到头了：碰到钟，或被挡杆挡住 */
  function outcome(): void {
    const ran = passes(), t = flight.to, id = serial++;
    hand.x = hand.to = stand = t; hand.v = 0;
    time = hand; phase = 'idle';
    go.disabled = false;
    held = !ran;
    hammer.to = ran ? tower.HAMMER.rest : tower.HAMMER.held;
    if (ran) {
      if (!instant()) { struck = 0; hammer.v = 7; jolt.v = 34; }
      runs.forEach(r => { if (r.day === dayOf(t)) archive(r); });
    } else if (!instant()) { hammer.v = 3.2; jolt.v = 7; jewel.v = -22; }
    const r: Run = { id, day: dayOf(t), ran, y: tower.MOUTH[1], vy: 0, z: new Spring(tower.MOUTH[2], 4.4, 4.5), roll: new Spring(0, 0, 2), size: new Spring(ran ? 0.8 : 0, ran ? 1 : 0, 6), glow: new Spring(1.4, 1, 1.5) };
    if (instant()) r.y = tower.DECK + tower.BALL;
    runs.push(r);
    waiting.x = ran ? 0 : waiting.x; waiting.to = 0.25;
    const li = document.createElement('li');
    li.dataset['run'] = String(id);
    li.dataset['kind'] = ran ? 'run' : 'skip';
    li.innerHTML = `<time>周${WEEK[r.day]} ${clockText(t)}</time><span>${ran ? (check.checked ? '有新提交，新机器已开工' : '新机器已开工') : '没有新东西，跳过'}</span>`;
    li.addEventListener('pointerenter', () => { hot = id; poke(); });
    li.addEventListener('pointerleave', () => { hot = -1; poke(); });
    log.prepend(li);
    while (log.children.length > KEEP) {
      const old = Number((log.lastElementChild as HTMLElement).dataset['run']);
      log.lastElementChild!.remove();
      runs.forEach(x => { if (x.id === old) archive(x); });
    }
    write();
  }
  function archive(r: Run): void { r.size.to = 0; r.glow.to = 0; }

  /* ---------- 控件 ---------- */
  function setGate(): void {
    if (held) take();
    finger.to = !check.checked ? tower.FINGER.away : fresh ? tower.FINGER.down : tower.FINGER.up;
    jewel.to = !check.checked ? 0 : fresh ? 0.8 : -0.8;
    news.inert = !check.checked;
    radios.forEach((b, i) => { const on = (i === 0) === fresh; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    poke();
  }
  function setNews(f: boolean, focus = false): void { fresh = f; setGate(); if (focus) radios[f ? 0 : 1]!.focus(); }
  check.addEventListener('change', setGate);
  radios.forEach((b, i) => {
    b.addEventListener('click', () => setNews(i === 0));
    b.addEventListener('keydown', e => { if (/^Arrow/.test(e.key)) { e.preventDefault(); setNews(i !== 0, true); } });
  });
  go.addEventListener('click', () => { if (phase === 'idle') fly(next()); });
  plates.forEach((b, i) => {
    b.addEventListener('click', () => {
      if (days.has(i) && days.size === 1) { upcoming.textContent = '至少留一天'; return; }
      if (!days.delete(i)) days.add(i);
      b.setAttribute('aria-pressed', String(days.has(i)));
      lit[i]!.to = days.has(i) ? 1 : 0;
      // 快进的终点可能就是刚被去掉的那天
      if (phase === 'fly') setTime(at); else write();
    });
    b.addEventListener('pointerenter', () => { warm[i]!.to = 1; poke(); });
    b.addEventListener('pointerleave', () => { warm[i]!.to = 0; poke(); });
  });
  for (const [el, unit, top] of [[hour, 60, 24], [minute, 1, 60]] as const) {
    const put = (v: number): void => setTime(unit === 60 ? mod(v, 24) * 60 + (at % 60) : Math.floor(at / 60) * 60 + mod(v, 60));
    el.addEventListener('focus', () => el.select());
    el.addEventListener('input', () => {
      const v = Number(el.value.replace(/\D/g, ''));
      if (el.value !== '' && v < top) put(v);
      if (/^\d\d$/.test(el.value) && el === hour) minute.focus();
    });
    el.addEventListener('blur', write);
    el.addEventListener('keydown', e => {
      const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      setTime(at + d * (unit === 60 ? 60 : 5));
      el.value = two(unit === 60 ? Math.floor(at / 60) : at % 60);
      el.select();
    });
  }

  /* ---------- 直接上手 ---------- */
  type Grip = 'minute' | 'hour' | 'bell' | 'finger';
  let seenAt: { shot: Shot; view: View } | null = null;
  let grip: Grip | null = null, raw = 0, angle = 0, from = { x: 0, y: 0 }, sure = true, shown = START;
  const spot = (x: number, y: number, z = tower.HAND_Z): [number, number] => tower.onPlane(seenAt!.shot.lens, seenAt!.view, x, y, z);
  const toHand = ([x, y]: [number, number], a: number, len: number): number => { const s = Math.sin(a), c = Math.cos(a), k = clamp(x * s + y * c, 0, len); return Math.hypot(x - k * s, y - k * c); };
  function find(x: number, y: number): Grip | null {
    if (!seenAt) return null;
    const p = spot(x, y), r = Math.hypot(...p), slop = 16 / toScreen(seenAt.shot.lens, seenAt.view, [0, 0, tower.HAND_Z])!.scale;
    if (r > 20.5) return null;
    const m = toHand(p, (TAU * mod(shown, 60)) / 60, 17), h = toHand(p, (TAU * mod(shown, 720)) / 720, 12);
    if (Math.min(m, h) < Math.max(slop, 1)) return m <= h ? 'minute' : 'hour';
    return striker(x, y) ?? 'minute';
  }
  /** 钟口那一带：挡杆，或钟与钟锤 */
  function striker(x: number, y: number): 'finger' | 'bell' | null {
    const [bx, by] = spot(x, y, tower.MOUTH[2]);
    if (Math.hypot(bx - 5.2, by + 10.6) < 2.4) return 'finger';
    return Math.abs(bx - 1.4) < 6.6 && by > -11.6 && by < -4.4 ? 'bell' : null;
  }
  /** 触屏上竖着起手是翻页：浏览器收走手势之前仍会送来几次移动，不能算拨针 */
  let finger1 = false;
  stage.addEventListener('pointerdown', e => { finger1 = e.pointerType === 'touch'; });
  reach('schedule', {
    over: p => {
      const g = p && find(p.x, p.y);
      touch[0].to = g === 'minute' ? 0.6 : 0; touch[1].to = g === 'hour' ? 0.6 : 0;
      if (g === 'finger') jewel.v += Math.sign(jewel.to) * 0.8;
      return !!g;
    },
    grab: p => {
      grip = find(p.x, p.y);
      if (!grip) return false;
      from = p; sure = !finger1;
      const [x, y] = spot(p.x, p.y);
      angle = Math.atan2(x, y); raw = time.x;
      return true;
    },
    drag: p => {
      if (grip !== 'minute' && grip !== 'hour') return;
      if (!sure && Math.abs(p.y - from.y) >= Math.abs(p.x - from.x)) { grip = null; return; }
      if (!tried || phase !== 'idle' || held || touch[0].to + touch[1].to < 1) { tried = true; take(); raw = hand.x; }
      sure = true;
      touch[grip === 'minute' ? 0 : 1].to = 1;
      const [x, y] = spot(p.x, p.y);
      if (Math.hypot(x, y) < 1.6) return;       // 离轴心太近，角度没有意义
      const a = Math.atan2(x, y), step = grip === 'minute' ? 5 : 30;
      raw += ((mod(a - angle + Math.PI, TAU) - Math.PI) / TAU) * (grip === 'minute' ? 60 : 720);
      angle = a;
      hand.to = detent(raw, step);
      const m = Math.round(raw / step) * step;
      if (m !== stand) { stand = m; at = mod(m, DAY); write(); }
      pin();
    },
    drop: (p, moved) => {
      // 指针可能正好垂在钟前面：没拖动就当作点它身后的东西
      const g = grip && !moved ? striker(p.x, p.y) ?? grip : grip;
      grip = null; touch[0].to = touch[1].to = 0;
      if (!g) return;
      if (moved) { if (g === 'minute' || g === 'hour') hand.to = stand; return; }
      pin();
      if (g === 'finger') { if (check.checked) setNews(!fresh); else { check.checked = true; setGate(); } return; }
      if (g === 'bell') { if (phase === 'idle') { take(); flight.to = stand; if (instant()) outcome(); else fall(); } return; }
      // 点一下数字：时针走到那个钟点，上午下午不变
      const [x, y] = spot(p.x, p.y);
      if (Math.hypot(x, y) > 12.6) { tried = true; setTime(Math.floor(at / 720) * 720 + mod(Math.round((Math.atan2(x, y) / TAU) * 12), 12) * 60 + (at % 60)); }
    },
  });

  /* ---------- 滚动推着时间走 ---------- */
  // 进来时从天亮前走到定好的钟点，离开时走到 23:40。动了手就先把离开的那一段往后让，钟停在你定的时间上
  let progress = 0;
  const yieldTo = new Spring(0.54, 0.54, 5);
  function pin(): void { if (progress > 0.52) yieldTo.to = Math.min(progress + 0.02, 0.76); }
  section.addEventListener('click', pin);
  const drift = (p: number, t: number): number => {
    const night = Math.floor(t / DAY) * DAY + 1420, late = ramp(p, yieldTo.x, Math.max(0.745, yieldTo.x + 0.03));
    return -215 * (1 - ramp(p, 0, 0.24)) + late * (night - t + (night < t ? DAY : 0));
  };

  const dayV = new Float32Array(28), orbV = new Float32Array(tower.ORBS * 4), glowV = new Float32Array(tower.ORBS * 4);
  setGate(); finger.x = finger.to; jewel.x = jewel.to;
  write();
  return {
    section: 'schedule',
    shot: (p, aspect) => {
      progress = p;
      if (p < 0.52) yieldTo.to = 0.54;
      shown = time.x + drift(p, time.x);
      const pitch = tower.pitchOf(aspect), shake = Math.exp(-struck * 2.2) * Math.sin(struck * 26) * 0.05, live = runs.filter(r => r.size.x > 0.01).slice(-tower.ORBS);
      plates.forEach((_, i) => dayV.set([lit[i]!.x, warm[i]!.x], i * 4));
      live.forEach((r, i) => {
        orbV.set([mix(tower.MOUTH[0], (r.day - 3) * pitch, r.roll.x), r.y, r.z.x, tower.BALL * r.size.x], i * 4);
        glowV[i * 4] = r.glow.x * (hot === r.id ? 1.9 : 1);
      });
      return tower.shot(p, aspect, {
        time: shown, speed: (time.v * TAU) / 60, touch: [touch[0].x, touch[1].x],
        hammer: hammer.x, finger: finger.x, jewel: jewel.x, waiting: waiting.x,
        wave: Number.isFinite(struck) ? [struck * 30, Math.exp(-struck * 1.2) * (1 - ramp(struck, 2, 3)), shake, struck < 3 ? Math.exp(-struck * 3) : 0] : [0, 0, 0, 0],
        jolt: jolt.x, lean: lean.x, today: today.x, days: dayV, orbs: orbV, glow: glowV, count: live.length,
      });
    },
    post: p => { const base = tower.post(p), hit = Number.isFinite(struck) ? Math.exp(-struck * 5) : 0; return { ...base, bloom: base.bloom! + 0.12 * hit, exposure: base.exposure! * (1 + 0.35 * hit) }; },
    place: (shot, view, seen) => {
      seenAt = { shot, view };
      const top = stage.getBoundingClientRect().top, pitch = tower.pitchOf(view.w / view.h);
      week.hidden = seen < 0.5;
      hint.classList.toggle('is-on', !tried && seen > 0.98 && progress > 0.22 && progress < 0.6);
      if (week.hidden) return;
      plates.forEach((b, i) => {
        const c = toScreen(shot.lens, view, [(i - 3) * pitch, tower.DISC, tower.FRONT]);
        b.style.visibility = c ? '' : 'hidden';
        if (c) { b.style.transform = `translate(${c.x.toFixed(1)}px,${(c.y - top).toFixed(1)}px) translate(-50%,-50%)`; b.style.setProperty('--d', `${(c.scale * 4.2).toFixed(1)}px`); }
      });
      const a = (TAU * mod(shown, 60)) / 60, tip = toScreen(shot.lens, view, [Math.sin(a) * 11, Math.cos(a) * 11, tower.HAND_Z]);
      if (tip) hint.style.transform = `translate(${tip.x.toFixed(1)}px,${(tip.y - top).toFixed(1)}px)`;
    },
    frame: f => {
      time.step(f.dt);
      if (phase === 'fly') {
        const left = flight.to - flight.x;
        // 将到未到：镜头凑近，钟锤抬高，钟里那台机器亮起来
        lean.to = left < 240 ? 1 : 0;
        hammer.to = tower.HAMMER.rest + 0.13 * ramp(left, 90, 8);
        waiting.to = left < 400 ? 0.9 : 0.35;
        if (left < 0.35) fall();
      }
      if (phase === 'fall') {
        swing += f.dt;
        const end = passes() ? tower.HAMMER.hit : tower.HAMMER.held;
        hammer.x = Math.max(end, tower.HAMMER.rest + 0.13 - 8 * swing * swing);
        hammer.v = 0;
        poke();
        if (hammer.x === end) outcome();
      } else hammer.step(f.dt);
      if (struck < 4) { struck += f.dt; poke(); if (struck > 1.1 && phase !== 'fly') lean.to = 0; } else struck = Infinity;
      if (held && lean.to && Math.abs(hammer.v) < 0.02) lean.to = 0;
      today.to = mod(time.x / DAY, 7);
      if (Math.abs(today.x - today.to) > 6) today.x = today.to;
      for (const r of runs) {
        const floor = tower.DECK + tower.BALL * r.size.x;
        if (r.y > floor || r.vy) {
          r.vy -= 30 * f.dt; r.y += r.vy * f.dt;
          if (r.y <= floor) { r.y = floor; if (r.vy < -4) { jolt.v += r.vy * -0.35; r.vy *= -0.3; } else r.vy = 0; r.roll.to = 1; }
          poke();
        }
        for (const s of [r.z, r.roll, r.size, r.glow]) s.step(f.dt);
      }
      while (runs[0] && runs[0].size.to === 0 && runs[0].size.x < 0.01) runs.shift();
      for (const s of [finger, jewel, waiting, lean, jolt, today, yieldTo, ...touch, ...lit, ...warm]) s.step(f.dt);
    },
  };
}
