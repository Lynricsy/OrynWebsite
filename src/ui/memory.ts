/**
 * 记忆：每个项目是一片海，记忆是停在海底管口的光。
 * 提问让相关的几条升到镜头前，结束回合让新学到的一条沉下去；文字与光读写同一份 seas。
 */
import type { Shot } from '../world/engine';
import { groundAt, rayAt, toScreen, type Spot } from '../world/lens';
import * as abyss from '../world/realms/abyss';
import type { Vec3, View } from '../world/state';
import { $, Spring, clamp, mix, poke, ramp, still, type Play } from './dom';
import { reach, type At } from './reach';

/** 文字、来自哪条线程、哪个提问用得上（-1 表示眼下都用不上）、停在哪根管子上 */
type Fact = readonly [text: string, thread: string, ask: number, x: number, z: number];
interface Project { name: string; asks: readonly string[]; known: readonly Fact[]; lessons: readonly Fact[] }
const PROJECTS: readonly Project[] = [
  {
    name: 'orb 调度', asks: ['并发唤醒偶尔失败', 'git 推送报 403', '截图测试忽好忽坏'],
    known: [
      ['唤醒前先给这台机器加锁，两次点击会抢同一台。', '修唤醒竞态', 0, 7, -42],
      ['这个问题要并发跑二十次才会出现，跑一次看不出来。', '修唤醒竞态', 0, 38, -66],
      ['main 有分支保护，只能推到新分支再开 PR。', '接入 CI', 1, 23, -30],
      ['报 403 先看账号对这个仓库有没有写权限。', '接入 CI', 1, 20, -58],
      ['截图前要等字体加载完，否则字宽会变。', '补界面测试', 2, 33, -78],
      ['CI 的时区是 UTC，截图里的日期会差一天。', '补界面测试', 2, 5, -74],
      ['数据库迁移只增不改，旧版本还要能读。', '升级数据库', -1, 35, -46],
    ],
    lessons: [
      ['锁要设过期时间，否则机器掉线后谁也唤不醒它。', '这一回合', 0, 21, -46],
      ['改动 workflow 文件，令牌还需要单独的 workflow 权限。', '这一回合', 1, 11, -34],
      ['动画会让截图对不上，测试里先关掉。', '这一回合', 2, 30, -57],
    ],
  },
  {
    name: '小店后台', asks: ['付款回调来了两次', '图片上传超时', '库存变成负数'],
    known: [
      ['回调要按订单号去重，对方没收到应答就会重发。', '对接支付', 0, 24, -34],
      ['金额一律按分存成整数，不用小数。', '对接支付', 0, 8, -44],
      ['超过 10 MB 的图先压缩再上传。', '商品图片', 1, 38, -60],
      ['压缩放到后台做，请求里只收文件。', '商品图片', 1, 19, -70],
      ['扣库存和下单要放在同一个事务里。', '秒杀活动', 2, 20, -40],
    ],
    lessons: [
      ['先应答再处理，回调超过五秒就算失败。', '这一回合', 0, 33, -50],
      ['手机拍的图要先按方向信息转正。', '这一回合', 1, 12, -56],
      ['取消订单要把库存加回去，只加一次。', '这一回合', 2, 28, -66],
    ],
  },
];

class Memory {
  /** 0 停在管口，1 到了镜头前 */
  readonly rise = new Spring(0, 0, 1.9);
  /** 1 还在头顶，0 落到管口 */
  readonly fall = new Spring(0, 0, 1.5);
  readonly gone = new Spring(0, 0, 1.6);
  readonly lit = new Spring(0.5, 0.5, 5);
  /** 浮在画面哪里、多大（相对 .risen 的像素）：槽位重排时滑过去，不瞬移 */
  readonly seat = [new Spring(0, 0, 4), new Spring(0, 0, 4), new Spring(1, 1, 4)] as const;
  readonly home: Vec3;
  readonly text: string; readonly thread: string; readonly ask: number;
  slot = 0;
  forgotten = false;
  /** 刚学到，还没落地 */
  sinking = false;
  at: Vec3;
  spot: Spot | null = null;
  readonly el = document.createElement('button');
  constructor(f: Fact, sea: number) {
    [this.text, this.thread, this.ask] = f;
    this.at = this.home = abyss.mouth(f[3] + sea * abyss.APART, f[4]);
    this.el.type = 'button';
    this.el.innerHTML = '<span></span>';
    this.el.firstElementChild!.textContent = this.text;
  }
}
interface Sea { facts: Memory[]; learned: Set<number> }
const fill = (i: number): Sea => ({ facts: PROJECTS[i]!.known.map(f => new Memory(f, i)), learned: new Set() });

const SLOTS = 3;
/** 潜器停在礁谷里的位置，以及没人指挥时灯照着的地方 */
const DOCK: Vec3 = [9, 17, -40], DOCK_TALL: Vec3 = [15, 9, -34], REST: Vec3 = [40, 44, -112];

export function mountMemory(): Play {
  const root = $('#memory'), panel = $('.sea', root), tabs = $('#sea-tabs'), asks = $('#sea-asks'), end = $<HTMLButtonElement>('#sea-end');
  const say = $('#sea-say'), again = $<HTMLButtonElement>('#sea-again'), risen = $('#sea-risen'), bed = $('#sea-bed'), card = $('#sea-card');
  const cardText = $('p', card), cardFrom = $('span', card), forgetBtn = $<HTMLButtonElement>('button', card);
  risen.innerHTML = '<li><i></i><p></p></li>'.repeat(SLOTS);
  const slots = [...risen.children].map(li => ({ li: li as HTMLElement, bell: $('i', li), text: $('p', li), who: null as Memory | null }));

  const seas = PROJECTS.map((_, i) => fill(i));
  /** 没有 WebGL：只剩文字与按钮 */
  let flat = false;
  let dock = DOCK, here = 0, asked = -1, touched = false, depth = 0, pointer: At | null = null;
  let hot: Memory | null = null, chosen: Memory | null = null;
  let last: { shot: Shot; view: View } | null = null;
  const cross = new Spring(0, 0, 2.1), wave = new Spring(1, 1, 1.3), waveAt = [0, 0] as [number, number];
  const aim = REST.map(x => new Spring(x, x, 4.5)), lamp = new Spring(0.7, 0.7, 4), turn = new Spring(0, 0, 2.2);
  const mem = new Float32Array(abyss.CAP * 4), form = new Float32Array(abyss.CAP * 4);

  const live = (): Memory[] => seas[here]!.facts.filter(m => !m.forgotten);

  /** 哪些浮着 → 海里的光、槽里的字、按钮状态 */
  function show(): void {
    const up = asked < 0 ? [] : live().filter(m => m.ask === asked && !m.sinking).slice(0, SLOTS);
    slots.forEach((s, i) => {
      s.who = up[i] ?? null;
      if (s.who) { s.who.slot = i; s.text.textContent = s.who.text; }
      s.li.classList.toggle('is-on', !!s.who);
      s.li.setAttribute('aria-hidden', String(!s.who));
    });
    risen.dataset['n'] = String(up.length);
    [...asks.children].forEach((b, i) => { b.setAttribute('aria-checked', String(i === asked)); (b as HTMLElement).tabIndex = i === Math.max(asked, 0) ? 0 : -1; });
    const s = seas[here]!;
    again.hidden = s.learned.size < PROJECTS[here]!.lessons.length && !s.facts.some(m => m.forgotten);
    poke();
  }
  function pickCard(m: Memory | null): void {
    chosen = m;
    card.hidden = !m;
    if (!m) return;
    const n = live().filter(x => x.thread === m.thread).length;
    cardText.textContent = m.text;
    cardFrom.textContent = m.thread === '这一回合' ? '这一回合学到的' : `来自线程「${m.thread}」`;
    forgetBtn.textContent = n > 1 ? `忘掉这条线程的 ${n} 条` : '忘掉这条线程的记忆';
    poke();
  }
  function ask(i: number): void {
    asked = i;
    pickCard(null);
    show();
    const n = slots.filter(s => s.who).length;
    say.textContent = n ? `浮上来 ${n} 条，Agent 带着它们开工。` : '这个问题用得上的都忘掉了，没有东西浮上来。';
  }
  function finish(): void {
    touched = true;
    const s = seas[here]!, all = PROJECTS[here]!.lessons;
    let i = asked >= 0 && !s.learned.has(asked) ? asked : all.findIndex((_, k) => !s.learned.has(k));
    asked = -1;
    pickCard(null);
    if (i < 0) { show(); say.textContent = '这个项目演示的几回合都学完了。'; return; }
    s.learned.add(i);
    const m = new Memory(all[i]!, here);
    s.facts.push(m);
    bed.append(m.el);
    m.lit.x = 2.4;
    if (last && !flat && !still.matches) { m.sinking = true; m.fall.x = 1; m.fall.to = 0; say.textContent = '这一回合学到一条，正在沉下去。'; }
    else land(m);
    show();
  }
  function land(m: Memory): void {
    m.sinking = false;
    m.lit.v = 9;
    [waveAt[0], waveAt[1]] = [m.home[0], m.home[2]];
    wave.x = 0; wave.v = 0;
    say.textContent = `记下了。再问「${PROJECTS[here]!.asks[m.ask]}」，它会一起浮上来。`;
    poke();
  }
  function forget(thread: string): void {
    const lost = live().filter(m => m.thread === thread);
    touched = true;
    const inBed = card.contains(document.activeElement);
    for (const m of lost) { m.forgotten = true; m.sinking = false; m.gone.to = 1; m.el.remove(); }
    pickCard(null);
    hot = null;
    show();
    say.textContent = `忘掉了 ${lost.length} 条，以后的回合不会再想起它们。`;
    if (inBed) (asks.querySelector<HTMLElement>('[tabindex="0"]'))?.focus({ preventScroll: true });
  }
  function enter(i: number): void {
    here = i;
    cross.to = i;
    asked = -1; hot = null;
    pickCard(null);
    [...tabs.children].forEach((b, k) => { b.setAttribute('aria-checked', String(k === i)); (b as HTMLElement).tabIndex = k === i ? 0 : -1; });
    asks.innerHTML = PROJECTS[i]!.asks.map(a => `<button type="button" role="radio">${a}</button>`).join('');
    bed.replaceChildren(...live().map(m => m.el));
    show();
  }

  /** 单选条：点选，或用方向键移动 */
  function radios(host: HTMLElement, pick: (i: number) => void): void {
    const at = (e: Event): number => [...host.children].indexOf((e.target as Element).closest('[role=radio]')!);
    host.addEventListener('click', e => { const i = at(e); if (i >= 0) { touched = true; pick(i); } });
    host.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0, i = at(e), n = host.children.length;
      if (!d || i < 0) return;
      e.preventDefault();
      touched = true;
      pick((i + d + n) % n);
      (host.children[(i + d + n) % n] as HTMLElement).focus({ preventScroll: true });
    });
  }
  tabs.innerHTML = PROJECTS.map(p => `<button type="button" role="radio">${p.name}</button>`).join('');
  radios(tabs, i => {
    if (i === here) return;
    const from = PROJECTS[here]!.name;
    enter(i);
    say.textContent = `换了一片海，「${from}」的记忆一条都看不见。`;
  });
  radios(asks, ask);
  end.addEventListener('click', finish);
  again.addEventListener('click', () => {
    const i = here;
    seas[i] = fill(i);
    enter(i);
    say.textContent = '海底恢复成刚来时的样子。';
    end.focus({ preventScroll: true });
  });
  const owner = (e: Event): Memory | null => live().find(m => m.el.contains(e.target as Node)) ?? null;
  bed.addEventListener('click', e => { const m = owner(e); if (m) { touched = true; pickCard(m); forgetBtn.focus({ preventScroll: true }); } });
  bed.addEventListener('focusin', e => { hot = owner(e); poke(); });
  bed.addEventListener('focusout', () => { hot = null; poke(); });
  forgetBtn.addEventListener('click', () => { if (chosen) forget(chosen.thread); });
  root.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !chosen) return;
    const back = chosen.el;
    pickCard(null);
    back.focus({ preventScroll: true });
  });

  /* ---------- 指针就是探照灯 ---------- */
  const nearest = (at: At, within: number): Memory | null => {
    let best: Memory | null = null, d = within;
    for (const m of live()) {
      if (!m.spot || m.sinking) continue;
      // 升上来的水母个头大，按伞的大小算
      const r = Math.hypot(at.x - m.spot.x, at.y - m.spot.y) - (m.rise.x > 0.7 ? slots[m.slot]!.bell.clientWidth / 2 : 0);
      if (r < d) { d = r; best = m; }
    }
    return best;
  };
  const down = (): boolean => !!last && depth > abyss.LANDED - 0.08;
  function light(at: At, within: number): void { pointer = at; hot = down() ? nearest(at, within) : null; }
  reach('memory', {
    over: at => {
      if (!at) { pointer = null; hot = null; return false; }
      light(at, 46);
      return hot !== null;
    },
    grab: at => {
      if (!down()) return false;
      light(at, 40);
      return true;
    },
    drag: at => { touched = true; light(at, 60); },
    drop: (at, moved) => {
      if (moved) return;
      touched = true;
      light(at, 40);
      pickCard(hot);
    },
  });

  /** 灯照向：指着的那条、指针下的礁、正在下沉的那条，都没有就回到原处 */
  function target(): Vec3 {
    const off = here * abyss.APART, m = hot ?? chosen ?? live().find(x => x.sinking);
    if (m) return m.rise.x > 0.5 ? m.at : m.home;
    if (pointer && last) {
      const { lens } = last.shot, g = groundAt(lens, last.view, pointer.x, pointer.y, 8);
      if (g && Math.hypot(g[0] - lens.pos[0], g[1] - lens.pos[2]) < 150) return [g[0], 8, g[1]];
      const { from, dir } = rayAt(lens, last.view, pointer.x, pointer.y);
      return [from[0] + dir[0] * 130, from[1] + dir[1] * 130, from[2] + dir[2] * 130];
    }
    return [REST[0] + off, REST[1], REST[2]];
  }

  /** 画面停了（没有 WebGL，或太慢而中途放弃）：正文摆好一次召回，下沉中的直接算落地 */
  function settle(): void {
    flat = true;
    panel.style.opacity = risen.style.opacity = '';
    panel.inert = bed.inert = false;
    for (const s of slots) s.li.style.removeProperty('--on');
    for (const m of seas.flatMap(s => s.facts)) { m.el.hidden = false; m.el.style.transform = ''; m.el.classList.remove('is-on'); if (m.sinking) land(m); }
    card.style.transform = '';
    if (!touched) ask(0);
  }

  enter(0);
  let time = 0;
  return {
    section: 'memory',
    shot: (p, aspect) => {
      depth = p;
      const s = abyss.shot(p, aspect, cross.x), l = s.lens, view = { w: document.documentElement.clientWidth, h: innerHeight };
      dock = aspect < 1 ? DOCK_TALL : DOCK;
      const sea = cross.x < 0.5 ? 0 : 1, off = sea * abyss.APART;
      mem.fill(0); form.fill(0);
      const frame = risen.getBoundingClientRect();
      let i = 0;
      for (const m of seas[sea]!.facts) {
        if (i === abyss.CAP) break;
        const k = m.rise.x, gone = clamp(m.gone.x);
        if (gone > 0.995) { m.spot = null; continue; }
        let R = 1;
        m.at = m.home;
        if (k > 0.001) {
          const [x, y, size] = m.seat, far = 16, { from, dir } = rayAt(l, view, frame.left + x.x, frame.top + y.x);
          const near: Vec3 = [from[0] + dir[0] * far, from[1] + dir[1] * far, from[2] + dir[2] * far];
          m.at = abyss.path(l, m.home, near, clamp(k));
          R = (size.x / 2 / view.h / l.focal) * far;
        }
        if (m.fall.x > 0.001) {
          const f = clamp(m.fall.x);
          m.at = [mix(m.home[0], l.pos[0] + 5, f * f) + Math.sin(f * 9) * 1.6 * f, mix(m.home[1], l.pos[1] + 16, f), mix(m.home[2], l.pos[2] - 26, f * f)];
        }
        const open = ramp(k, 0.45, 0.95);
        mem.set([...m.at, m.lit.x * (1 - ramp(gone, 0.05, 0.6))], i * 4);
        form.set([open, time * 1.7 + i * 2.1, gone, R * mix(0.35, 1, open)], i * 4);
        i++;
      }
      // 下沉途中潜器在镜头前带路，到底后停进礁谷
      const lead = ramp(l.pos[1], 30, 130), ahead = l.pos[1] + 52 * Math.tan(l.pitch! * 0.85 - 0.1);
      const sub: Vec3 = [mix(dock[0] + off, l.pos[0] + (aspect < 1 ? 4 : 9), lead), mix(dock[1], ahead, lead) + 0.5 * Math.sin(time * 0.4), mix(dock[2], l.pos[2] - 52, lead)];
      s.values = {
        ...s.values, mem, form, sub: [...sub, turn.x], aim: [aim[0]!.x, aim[1]!.x, aim[2]!.x, lamp.x],
        wave: [waveAt[0], waveAt[1], 4 + 95 * wave.x, 1.5 * (1 - ramp(wave.x, 0.15, 0.97))],
        tint: sea ? [0.32, 0.95, 0.62] : [1, 0.42, 0.62],
      };
      return s;
    },
    post: abyss.post,
    place: (shot, view, seen) => {
      last = { shot, view };
      const top = bed.getBoundingClientRect().top, left = bed.getBoundingClientRect().left, on = seen > 0.5 && down();
      for (const m of live()) {
        m.spot = on && Math.abs(cross.x - here) < 0.3 ? toScreen(shot.lens, view, m.at) : null;
        const s = m.spot;
        m.el.hidden = !s || m.rise.to > 0.5;
        if (!s) continue;
        const w = m.el.firstElementChild!.clientWidth, x = clamp(s.x, 16 + w / 2, view.w - 16 - w / 2) - s.x;
        m.el.style.transform = `translate(${(s.x - left).toFixed(1)}px,${(s.y - top).toFixed(1)}px)`;
        m.el.style.setProperty('--x', `${x.toFixed(1)}px`);
      }
      if (chosen?.spot) {
        const { x, y } = chosen.spot, w = card.offsetWidth, h = card.offsetHeight, below = y + 26 + h < view.h - 16;
        card.style.transform = `translate(${(clamp(x - w / 2, 16, view.w - w - 16) - left).toFixed(1)}px,${((below ? y + 26 : Math.max(y - h - 26, 76)) - top).toFixed(1)}px)`;
      }
    },
    frame: f => {
      if (document.documentElement.classList.contains('no-gl')) { if (!flat) settle(); return; }
      const on = down() && f.seen > 0.35;
      panel.style.opacity = risen.style.opacity = on ? '1' : '0';
      panel.inert = bed.inert = !on;
      time = f.now;
      if (on && !touched) { touched = true; ask(0); }
      cross.step(f.dt); wave.to = 1; wave.step(f.dt);
      // 光圈扫到近处时，状态文字后面的暗跟着加深
      say.style.setProperty('--wave', (1 - ramp(wave.x, 0.6, 0.97)).toFixed(3)); lamp.to = down() ? 1 : 0.6; lamp.step(f.dt);
      const settled = Math.abs(cross.x - here) < 0.25;
      seas.forEach((s, i) => {
        for (const m of s.facts) {
          const up = on && settled && i === here && slots[m.slot]!.who === m;
          if (up) {
            const a = risen.getBoundingClientRect(), b = slots[m.slot]!.bell.getBoundingClientRect();
            [b.left + b.width / 2 - a.left, b.top + b.height / 2 - a.top, b.width].forEach((to, n) => {
              const s = m.seat[n]!;
              s.to = to;
              if (m.rise.x < 0.02) { s.x = to; s.v = 0; }
            });
          }
          for (const s of m.seat) s.step(f.dt);
          m.rise.to = up ? 1 : 0;
          m.lit.to = up ? 1.25 : m.sinking ? 2.4 : m === hot || m === chosen ? 1.9 : asked >= 0 ? 0.42 : 0.75;
          m.rise.step(f.dt); m.fall.step(f.dt); m.gone.step(f.dt); m.lit.step(f.dt);
          if (m.sinking && m.fall.x < 0.035) land(m);
        }
      });
      for (const s of slots) s.li.style.setProperty('--on', s.who ? ramp(s.who.rise.x, 0.8, 0.97).toFixed(3) : '0');
      for (const m of live()) m.el.classList.toggle('is-on', (m === hot && m !== chosen) || m.sinking);
      const to = target();
      // 横渡时灯跟着潜器一起过去，不从九百米外扫过来
      if (Math.abs(aim[0]!.x - to[0]) > 400) aim.forEach((a, i) => { a.x = to[i]!; a.v = 0; });
      aim.forEach((a, i) => { a.to = to[i]!; a.step(f.dt); });
      const dx = aim[0]!.x - dock[0] - here * abyss.APART, dz = aim[2]!.x - dock[2], yaw = Math.atan2(-dx, -dz);
      turn.to = turn.x + Math.atan2(Math.sin(yaw - turn.x), Math.cos(yaw - turn.x));
      turn.step(f.dt);
    },
  };
}
