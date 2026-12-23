/**
 * 三块屏幕一条线程。消息先沿线到 orb，再从 orb 分到每块连着的屏；光脉冲抵达时那块屏才显示它。
 * 断开的屏收不到，连上后按顺序补齐。线、插头与屏幕的状态只有这里一份，画面与 DOM 都从它读。
 */
import * as strand from '../world/realms/strand';
import { rayAt, toScreen, type Spot } from '../world/lens';
import type { Lens } from '../world/engine';
import type { Vec3, View } from '../world/state';
import { $, Spring, clamp, mix, poke, ramp, still, type Frame, type Play } from './dom';
import { reach, type At } from './reach';

const REPLY = '收到。改完会在这条线程里告诉你。';
const MODES = 6;
const TRAVEL = 0.85;      // 脉冲走完一根线的秒数
const GAP = 0.42;         // 同一根线上相邻两个脉冲至少隔开多少（以走完全程为 1）

interface Msg { who: 'me' | 'ai'; text: string; /** 发送方屏上先显示的那一行，等 orb 确认 */ echo?: HTMLElement }
/** dir 1 从 orb 到屏幕，-1 从屏幕到 orb；t 为负表示还在排队 */
interface Beat { to: Screen; dir: 1 | -1; t: number; msg: Msg }
interface Screen {
  name: string; slab: HTMLElement; scr: HTMLElement; feed: HTMLElement; input: HTMLInputElement; plug: HTMLButtonElement; note: HTMLElement;
  on: boolean; linked: boolean; sent: number; shown: number;
  power: Spring; taut: Spring; heat: Spring; flash: Spring; end: [Spring, Spring, Spring] | null;
  /** 弦的各阶振型：位移与归一速度，单位米 */
  q: Float64Array; u: Float64Array;
}

const SCREENS = [
  { key: 'term', name: '终端', title: 'oryn thread attach' },
  { key: 'web', name: '浏览器', title: '修 git 代理的 403' },
  { key: 'hand', name: '手机', title: '修 git 代理的 403' },
] as const;

export function mountSync(): Play {
  const host = $('#sync'), stage = host.closest<HTMLElement>('.stage')!, section = $('#devices'), root = document.documentElement;
  host.innerHTML = SCREENS.map(({ key, name, title }) => `
    <div class="slab ${key}"><button type="button" class="plug"></button><div class="scr"><header>${title}</header><div class="feed"${key === 'web' ? ' aria-live="polite"' : ''}></div><p class="note" role="status"></p>
      <form><label class="sr" for="say-${key}">在${name}里给 Agent 发一句话</label><input id="say-${key}" maxlength="60" autocomplete="off" enterkeyhint="send" placeholder="说一句" /><button type="submit">发送</button></form></div></div>`).join('') + '<div class="core" aria-hidden="true"><span>orb</span></div><p class="hint">线能拨，插头能拔</p>';
  const platforms = $('.platforms', section);
  const core = $('.core', host), coreTag = $('.core span', host), hint = $('.hint', host);

  const screens = SCREENS.map(({ key, name }): Screen => {
    const slab = $(`.${key}`, host);
    return {
      name, slab, scr: $('.scr', slab), feed: $('.feed', slab), input: $<HTMLInputElement>('input', slab), plug: $<HTMLButtonElement>('.plug', slab), note: $('.note', slab),
      on: true, linked: true, sent: 0, shown: 0,
      power: new Spring(1, 1, 7), taut: new Spring(1, 1, 6), heat: new Spring(0), flash: new Spring(0, 0, 3.2), end: null,
      q: new Float64Array(MODES), u: new Float64Array(MODES),
    };
  });
  const log: Msg[] = [];
  let beats: Beat[] = [], replyIn = Infinity;
  let progress = 0;
  const glow = new Spring(1, 1, 4);

  /* ---------- 消息 ---------- */
  const write = (s: Screen, m: Msg): HTMLElement => {
    const p = document.createElement('p');
    p.className = m.who; p.textContent = m.text;
    s.feed.append(p);
    while (s.feed.children.length > 6) s.feed.firstElementChild!.remove();
    return p;
  };
  /** orb 上有、这块屏还没有的，按顺序发过去 */
  const catchUp = (s: Screen): void => {
    if (!s.linked) return;
    for (; s.sent < log.length; s.sent++) {
      const last = beats.findLast(b => b.to === s && b.dir === 1);
      beats.push({ to: s, dir: 1, t: Math.min(0, (last?.t ?? 1) - GAP), msg: log[s.sent]! });
    }
  };
  const arrive = (b: Beat): void => {
    const s = b.to;
    if (b.dir < 0) {
      log.push(b.msg);
      glow.x = 2.2;
      replyIn = 1.5;
      screens.forEach(catchUp);
      screens.forEach(label);
      return;
    }
    s.shown++;
    if (b.msg.echo && s.feed.contains(b.msg.echo)) { b.msg.echo.classList.remove('wait'); s.feed.append(b.msg.echo); }
    else write(s, b.msg);
    s.flash.x = 1;
    strike(s, 0.93, 0.8);
  };
  const send = (s: Screen): void => {
    const text = s.input.value.trim();
    if (!text) return;
    if (!s.linked) { s.note.textContent = '这块屏断开了，发不出去。先连上，或换一块屏发。'; return; }
    s.input.value = '';
    const msg: Msg = { who: 'me', text };
    msg.echo = write(s, msg);
    msg.echo.classList.add('wait');
    const last = beats.findLast(b => b.to === s && b.dir < 0);
    beats.push({ to: s, dir: -1, t: Math.min(0, (last?.t ?? 1) - GAP), msg });
    strike(s, 0.93, 1.2);
  };

  /* ---------- 插头 ---------- */
  const label = (s: Screen): void => {
    const missed = s.on ? 0 : log.length - s.shown;
    s.plug.textContent = s.on ? '断开' : missed ? `连上，补 ${missed} 条` : '连上';
    s.plug.setAttribute('aria-label', `${s.name}：${s.plug.textContent}`);
  };
  const setPlug = (s: Screen, on: boolean): void => {
    if (s.on === on) return;
    s.on = on;
    hint.classList.add('used');
    s.note.textContent = on ? '' : '已断开。这期间的消息，连上再补。';
    if (!on) {
      // 路上的脉冲随线一起断掉：没到 orb 的退回输入框，没到屏的下次补发
      const lost = beats.filter(b => b.to === s && b.dir < 0);
      beats = beats.filter(b => b.to !== s);
      s.linked = false; s.slab.classList.add('off'); s.sent = s.shown; s.power.to = 0;
      if (lost.length) {
        lost.forEach(b => b.msg.echo!.remove());
        s.input.value = lost.map(b => b.msg.text).join(' ');
        s.note.textContent = '断开得太快，这句没发出去，放回输入框了。';
      }
      strike(s, 0.8, 3.4);
    }
    label(s);
    poke();
  };

  screens.forEach(s => {
    $('form', s.slab).addEventListener('submit', e => { e.preventDefault(); send(s); });
    s.input.addEventListener('input', () => strike(s, 0.9, 0.5));
    s.plug.addEventListener('click', () => setPlug(s, !s.on));
    label(s);
  });
  for (const m of [{ who: 'me', text: '推送时偶尔 403，查一下' }, { who: 'ai', text: '令牌在重定向后丢了。已修，测试通过，PR 开好了。' }] satisfies Msg[]) {
    log.push(m);
    screens.forEach(s => { write(s, m); s.sent = s.shown = log.length; });
  }
  screens[0]!.input.value = '顺便把重试次数改成 5';
  // 键盘走进来而石碑不在画面里时，把镜头带回石碑前
  host.addEventListener('focusin', () => {
    if (!still.matches && !root.classList.contains('no-gl') && (progress < 0 || progress > 0.8)) scrollTo({ top: section.offsetTop + (section.offsetHeight - innerHeight) * 0.5 });
  });

  /* ---------- 弦 ---------- */
  /** 在 t 处敲一下，power 约等于最大位移（米） */
  function strike(s: Screen, t: number, power: number): void {
    if (still.matches) return;
    for (let n = 1; n <= MODES; n++) s.u[n - 1]! += power * Math.sin(n * Math.PI * t) / n;
    poke();
  }
  /** 捏住 t 处拉开 by 米：弦成折线，松手后各阶自由振动 */
  function pull(s: Screen, t: number, by: number): void {
    const a = clamp(t, 0.04, 0.96);
    for (let n = 1; n <= MODES; n++) { s.q[n - 1] = 2 * by * Math.sin(n * Math.PI * a) / (n * n * Math.PI ** 2 * a * (1 - a)); s.u[n - 1] = 0; }
  }
  function ring(s: Screen, dt: number): void {
    let left = 0;
    for (let n = 1; n <= MODES; n++) {
      const w = 13 * n * dt, e = still.matches ? 0 : Math.exp(-(0.9 + 0.4 * n) * dt), c = Math.cos(w), d = Math.sin(w), q = s.q[n - 1]!, u = s.u[n - 1]!;
      s.q[n - 1] = (q * c + u * d) * e; s.u[n - 1] = (u * c - q * d) * e;
      left += Math.abs(q) + Math.abs(u);
    }
    if (left > 0.01) poke(); else { s.q.fill(0); s.u.fill(0); }
  }

  /* ---------- 版面与场景 ---------- */
  let site: strand.Site | null = null, lens: Lens | null = null, view: View | null = null, drawn = false;
  const nodes: (Spot & { p: Vec3 })[][] = [[], [], []];
  const ports: Vec3[] = [];
  /** 相对舞台的布局位置，不受 transform 影响 */
  const box = (el: HTMLElement): strand.Rect => {
    let x = 0, y = 0;
    for (let e: HTMLElement | null = el; e && e !== stage; e = e.offsetParent as HTMLElement | null) { x += e.offsetLeft; y += e.offsetTop; }
    return { x, y, w: el.offsetWidth, h: el.offsetHeight };
  };
  const measure = (): strand.Site => {
    const v = { w: root.clientWidth, h: innerHeight };
    site = strand.survey(v, screens.map(s => box(s.slab)), box(core));
    site.stones.forEach((q, i) => { const dx = q.half * (i === 2 ? -0.35 : i === 0 && v.w < v.h ? 0 : 0.45); ports[i] = [q.foot[0] + dx, q.height - q.slope * dx + 1.6, q.foot[2] - q.height * 0.08]; });
    poke();
    return site;
  };
  const watch = new ResizeObserver(() => { site = null; poke(); });
  for (const el of [stage, core, ...screens.map(s => s.slab)]) watch.observe(el);

  const frame = (f: Frame): void => {
    if (!drawn && !root.classList.contains('no-gl')) { host.style.opacity = '0'; for (const s of screens) s.slab.style.transform = ''; }
    drawn = false;
    progress = f.lag;
    hint.classList.toggle('away', f.lag < -0.1 || f.lag > 0.75);
    const { stones } = site ?? measure();
    if ((replyIn -= f.dt) <= 0) {
      replyIn = Infinity;
      log.push({ who: 'ai', text: REPLY });
      glow.x = 2.2;
      screens.forEach(catchUp); screens.forEach(label);
    }
    if (replyIn < Infinity) poke();
    glow.to = replyIn < Infinity ? 1.5 : 1;
    glow.step(f.dt);
    screens.forEach((s, i) => {
      const port = ports[i]!, q = stones[i]!;
      const goal: Vec3 = held?.s === s && held.at ? held.at : s.on ? port : [q.foot[0] + (i === 2 && innerWidth < innerHeight ? -1 : 1) * (q.half * 1.05 + 2), 1.4, q.foot[2] + 4];
      s.end ??= [new Spring(goal[0], goal[0], 7), new Spring(goal[1], goal[1], 7), new Spring(goal[2], goal[2], 7)];
      s.taut.to = held?.s === s && held.at ? 0.8 : s.on ? 1 : 0;
      s.end.forEach((e, k) => { e.to = goal[k]!; e.step(f.dt); });
      for (const x of [s.power, s.taut, s.heat, s.flash]) x.step(f.dt);
      if (held?.s !== s || held.at) ring(s, f.dt);
      if (s.on && !s.linked && Math.hypot(...s.end.map((e, k) => e.x - port[k]!)) < 0.4) {
        s.linked = true; s.slab.classList.remove('off'); s.power.to = 1;
        strike(s, 0.9, 2.6);
        catchUp(s); label(s);
      }
    });
    if (beats.length) {
      poke();
      for (const b of beats) b.t += still.matches ? 1e3 : f.dt / TRAVEL;
      const done = beats.filter(b => b.t >= 1);
      beats = beats.filter(b => b.t < 1);
      done.forEach(arrive);
    }
  };

  /** 线上 t 处（0 在 orb，1 在插头）的世界坐标 */
  const along = (s: Screen, t: number): Vec3 => {
    const { orb, radius } = site!, e = s.end!, d: Vec3 = [e[0].x - orb[0], e[1].x - orb[1], e[2].x - orb[2]], far = Math.hypot(...d), k = mix(radius / far, 1, t);
    let wave = 0;
    for (let n = 1; n <= MODES; n++) wave += s.q[n - 1]! * Math.sin(n * Math.PI * t);
    const flat = Math.hypot(d[0], d[1]) || 1;
    return [orb[0] + d[0] * k - d[1] / flat * wave, Math.max(0.9, orb[1] + d[1] * k - 4 * t * (1 - t) * mix(26, 4.5, s.taut.x) + d[0] / flat * wave), orb[2] + d[2] * k];
  };

  /* ---------- 用手 ---------- */
  /** at 有值：插头握在手里；否则捏着线上的 t 处 */
  let held: { s: Screen; t: number; plug: boolean; at: Vec3 | null; from: At } | null = null;
  let last: At | null = null;
  const tip = (i: number): Spot | null => nodes[i]!.at(-1) ?? null;
  const near = (at: At): { i: number; t: number; plug: boolean } | null => {
    let best = 24, hit: { i: number; t: number; plug: boolean } | null = null;
    for (let i = 0; i < 3; i++) {
      const p = lens && view && ports[i] ? toScreen(lens, view, ports[i]!) : null, e = tip(i);
      if ([p, e].some(q => q && Math.hypot(q.x - at.x, q.y - at.y) < 30)) return { i, t: 1, plug: true };
      const n = nodes[i]!;
      for (let k = 0; k + 1 < n.length; k++) {
        const a = n[k]!, b = n[k + 1]!, dx = b.x - a.x, dy = b.y - a.y, h = clamp(((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx * dx + dy * dy || 1));
        const r = Math.hypot(at.x - a.x - dx * h, at.y - a.y - dy * h);
        if (r < best) { best = r; hit = { i, t: (k + h) / (n.length - 1), plug: false }; }
      }
    }
    return hit;
  };
  /** 指针这一步划过了哪些线：每划过一根就拨一下，力度随速度 */
  const sweep = (a: At, b: At): void => nodes.forEach((n, i) => {
    for (let k = 0; k + 1 < n.length; k++) {
      const p = n[k]!, q = n[k + 1]!, rx = b.x - a.x, ry = b.y - a.y, sx = q.x - p.x, sy = q.y - p.y, den = rx * sy - ry * sx;
      if (!den) continue;
      const u = ((p.x - a.x) * sy - (p.y - a.y) * sx) / den, h = ((p.x - a.x) * ry - (p.y - a.y) * rx) / den;
      if (u < 0 || u > 1 || h < 0 || h > 1) continue;
      const d = den / Math.hypot(sx, sy);
      strike(screens[i]!, (k + h) / (n.length - 1), Math.sign(d) * clamp(Math.abs(d) * 1.4, 12, 46) / p.scale);
      hint.classList.add('used');
    }
  });
  reach('devices', {
    over(at) {
      if (at && last) sweep(last, at);
      last = at;
      const hit = at && near(at);
      screens.forEach((s, i) => { s.heat.to = hit && hit.i === i ? 1 : 0; });
      return !!hit;
    },
    grab(at) {
      const hit = near(at);
      if (!hit) return false;
      held = { s: screens[hit.i]!, t: hit.t, plug: hit.plug, at: null, from: at };
      held.s.heat.to = 1;
      hint.classList.add('used');
      return true;
    },
    drag(at) {
      if (!held || !lens || !view) return;
      const i = screens.indexOf(held.s), port = ports[i]!;
      if (held.plug) {
        const { from, dir } = rayAt(lens, view, at.x, at.y), k = (port[2] - from[2]) / dir[2];
        held.at = [from[0] + dir[0] * k, Math.max(1, from[1] + dir[1] * k), port[2]];
        if (held.s.on && Math.hypot(at.x - held.from.x, at.y - held.from.y) > 40) setPlug(held.s, false);
        return;
      }
      const n = nodes[i]!, a = n[Math.floor(held.t * (n.length - 2))]!, b = n[Math.floor(held.t * (n.length - 2)) + 1]!, len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const by = ((at.x - held.from.x) * (b.y - a.y) - (at.y - held.from.y) * (b.x - a.x)) / len;
      pull(held.s, held.t, clamp(by, -110, 110) / a.scale);
    },
    drop(at, moved) {
      if (!held || !lens || !view) return;
      const { s, plug, t, at: grip } = held, port = toScreen(lens, view, ports[screens.indexOf(s)]!);
      held = null;
      s.heat.to = 0;
      if (plug && !moved) setPlug(s, !s.on);
      else if (plug && grip) setPlug(s, s.on || !!port && Math.hypot(port.x - at.x, port.y - at.y) < 46);
      else if (!moved) strike(s, t, 24 / (tip(screens.indexOf(s))?.scale ?? 16));
    },
  });

  const line = new Float32Array(strand.LINKS * strand.NODES * 4), bound = new Float32Array(12), beat = new Float32Array(32), spark = new Float32Array(32);
  return {
    section: 'devices',
    frame,
    shot: (p, aspect) => strand.shot(p, aspect, site ?? measure()),
    post: strand.post,
    place(shot, v, seen) {
      drawn = true; lens = shot.lens; view = v;
      const { stones, orb, radius, walker } = site ?? measure(), r = stage.getBoundingClientRect(), l = shot.lens;
      host.style.opacity = ramp(seen, 0.5, 0.7).toFixed(3);
      // 镜头开始飞越石碑时，说明先让开
      const past = still.matches ? 0 : ramp(progress, 0.66, 0.76);
      platforms.style.opacity = (1 - past).toFixed(3);
      platforms.inert = past > 0.5;
      const stone: number[] = [], pane: number[] = [], state: number[] = [], port: number[] = [];
      screens.forEach((s, i) => {
        const q = stones[i]!, a = strand.onStone(q, q.box.x + s.scr.offsetLeft, q.box.y + s.scr.offsetTop), b = strand.onStone(q, q.box.x + s.scr.offsetLeft + s.scr.offsetWidth, q.box.y + s.scr.offsetTop + s.scr.offsetHeight);
        s.slab.style.transform = strand.facing(q, l, v, r.left + q.box.x, r.top + q.box.y);
        stone.push(q.foot[0], q.height, q.foot[2], q.half);
        pane.push(a[0], b[0], b[1], a[1]);
        state.push(s.power.x, s.flash.x, i ? 1 : 0, q.slope);
        port.push(...ports[i]!, s.power.x);

        const n = nodes[i]!, lo = [9, 9], hi = [-9, -9];
        n.length = 0;
        for (let k = 0; k < strand.NODES; k++) {
          const t = k / (strand.NODES - 1), p = along(s, t), at = toScreen(l, v, p), o = (i * strand.NODES + k) * 4;
          // 线从镜头旁边经过时，背后的一段收成一点
          if (at && at.scale < v.h) n.push({ ...at, p });
          const c = n.at(-1);
          if (!c) continue;
          const x = (c.x - v.w / 2) / v.h, y = (v.h / 2 - c.y) / v.h;
          let shake = 0;
          for (let m = 1; m <= MODES; m++) shake += s.u[m - 1]! * Math.sin(m * Math.PI * t);
          line.set([x, y, Math.hypot(c.p[0] - l.pos[0], c.p[1] - l.pos[1], c.p[2] - l.pos[2]), Math.min(1.5, Math.abs(shake) * 0.55 + s.heat.x * 0.35)], o);
          lo[0] = Math.min(lo[0]!, x); lo[1] = Math.min(lo[1]!, y); hi[0] = Math.max(hi[0]!, x); hi[1] = Math.max(hi[1]!, y);
        }
        bound.set([lo[0]! - 0.1, lo[1]! - 0.1, hi[0]! + 0.1, hi[1]! + 0.1], i * 4);
      });
      beat.fill(0); spark.fill(0);
      beats.filter(b => b.t > 0).slice(0, 8).forEach((b, k) => {
        const t = b.dir > 0 ? b.t : 1 - b.t, power = ramp(b.t, 0, 0.08);
        beat.set([screens.indexOf(b.to), t, power, b.dir], k * 4);
        spark.set([...along(b.to, t), power], k * 4);
      });
      Object.assign(shot.values, {
        stone: new Float32Array(stone), pane: new Float32Array(pane), state: new Float32Array(state), port: new Float32Array(port),
        orb: [...orb, radius], walker, core: glow.x, line, bound, beat, spark,
      });
      const c = toScreen(l, v, orb), w = ports[2]!, h = toScreen(l, v, [mix(orb[0], w[0], 0.55), mix(orb[1], w[1], 0.55) - 5, mix(orb[2], w[2], 0.55)]);
      if (c) coreTag.style.transform = `translate(${(c.x - r.left - core.offsetLeft - core.offsetWidth / 2).toFixed(1)}px, ${(c.y + radius * c.scale - r.top - core.offsetTop - core.offsetHeight).toFixed(1)}px)`;
      if (h) hint.style.transform = `translate(${(h.x - r.left).toFixed(1)}px, ${(h.y - r.top).toFixed(1)}px)`;
    },
  };
}
