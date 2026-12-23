/**
 * 远程桌面与密码门：Agent 走到验证码停下；你接管、输入、交还，它把剩下的做完。
 * 验证码的六位就是门上的六道环，输入框与环读写同一份 digits。
 */
import type { Shot } from '../world/engine';
import { toScreen } from '../world/lens';
import * as lock from '../world/realms/lock';
import type { View } from '../world/state';
import { $, Spring, clamp, poke, still, type Play } from './dom';
import { reach } from './reach';

type Mode = 'agent' | 'ask' | 'user' | 'back' | 'done';
const TEXT: Record<Mode, string> = {
  agent: 'Agent 操作中', ask: '需要你输入验证码', user: '你已接管', back: 'Agent 操作中', done: '部署完成，桌面已空闲',
};
/** 各阶段的光：门边的暮光、读数灯、门后的光 */
const LIGHT: Record<Mode, [number, number, number]> = {
  agent: [0, 0.25, 0.8], ask: [1, 0.7, 0.8], user: [0.3, 1, 1], back: [0, 0.4, 1.35], done: [0, 0.15, 1.2],
};
const NAME = 'ops@oryn-demo';
/** 没拨过的环停在两个数字之间；缺口此时离正上方至少两格半 */
const IDLE = [7.5, 3.5, 5.5, 8.5, 2.5, 1.5];
const HOLE = '_', STEP = Math.PI / 5;
const mod = (x: number, n: number): number => ((x % n) + n) % n;
/** 环上每十格一圈：折回到离 0 最近的一侧 */
const near = (x: number, n = 10): number => mod(x + n / 2, n) - n / 2;

export function mountDesk(): Play {
  const el = $('#desk');
  el.innerHTML = `
    <div class="desk-bar" data-mode="agent"><span aria-live="polite"></span><button type="button" class="btn small" id="tk-btn">接管</button></div>
    <div class="desk-screen">
      <form autocomplete="off" novalidate>
        <label>账号<input type="text" readonly tabindex="-1" id="tk-user" /></label>
        <label>验证码<input id="tk-input" inputmode="numeric" maxlength="7" placeholder="6 位数字" aria-describedby="tk-msg" disabled /></label>
        <button type="submit" id="tk-login" tabindex="-1">登录</button>
        <p id="tk-msg" role="status"></p>
      </form>
      <div class="site-done"><b>v2.3 已上线</b><span>3 个实例，健康检查全部通过</span><button type="button" class="link" id="tk-again">再演示一次</button></div>
      <svg class="cursor" viewBox="0 0 20 24" aria-hidden="true"><path d="M2 1.5 17.6 13l-7.2 1-3.9 6.6z"/></svg>
    </div>`;
  const bar = $('.desk-bar', el), say = $('span', bar), btn = $<HTMLButtonElement>('#tk-btn');
  const user = $<HTMLInputElement>('#tk-user'), input = $<HTMLInputElement>('#tk-input'), login = $<HTMLButtonElement>('#tk-login');
  const again = $<HTMLButtonElement>('#tk-again'), msg = $('#tk-msg'), screen = $('.desk-screen', el), cursor = $('.cursor', el) as unknown as SVGElement, phone = $('#tk-phone');
  const finish = $('.site-done', el), dial = $('#tk-dial'), hint = $('#tk-hint'), stage = dial.parentElement!;
  const code = [...$('#tk-code').textContent!.replace(/\D/g, '')].map(Number);

  let mode: Mode = 'agent', t = 0;
  const digits: (number | null)[] = code.map(() => null);
  const cx = new Spring(0.8, 0.8, 5), cy = new Spring(0.85, 0.85, 5);
  // 越往里的环越慢半拍，一次粘贴六位时会依次到位
  const turn = IDLE.map((x, i) => new Spring(x, x, 6.4 - 0.5 * i)), touch = IDLE.map(() => new Spring(0, 0, 12));
  const [rim, lamp, glow] = LIGHT.agent.map(x => new Spring(x, x, 4)) as [Spring, Spring, Spring];
  const gap = new Spring(0, 0, 1.9), probe = new Spring(0, 0, 4);
  const seam = new Spring(0, 0, 3), jolt = new Spring(0, 0, 16);
  const walkX = new Spring(-7, -7, 1.7), walkZ = new Spring(22, 22, 1.7), figure = new Spring(0, 0, 3);
  const ring = new Float32Array(lock.RINGS * 4);
  let seenAt: { shot: Shot; view: View } | null = null;
  let hot: number | null = null, held: { ring: number; angle: number; x: number; y: number; live: boolean } | null = null, tried = false, keys = false;
  const seated = IDLE.map(() => true);

  const right = (): boolean => digits.every((d, i) => d === code[i]);
  function go(m: Mode, focus = true): void {
    mode = m; t = 0;
    if (m === 'back') keys = el.contains(document.activeElement);
    bar.dataset['mode'] = m;
    say.textContent = TEXT[m];
    btn.hidden = m === 'done' || m === 'back';
    btn.textContent = m === 'user' ? '交还' : '接管';
    input.disabled = m !== 'user';
    screen.classList.toggle('is-done', m === 'done');
    finish.inert = m !== 'done';
    phone.classList.toggle('is-on', m === 'ask' || m === 'user');
    [rim.to, lamp.to, glow.to] = LIGHT[m];
    if (m === 'user' && focus) input.focus({ preventScroll: true });
    // 交还时按钮与输入框都会失效：焦点还在这里没去别处，就接到「再演示一次」上
    if (m === 'done' && keys && document.activeElement === document.body) again.focus({ preventScroll: true });
    if (m === 'agent') {
      user.value = '';
      walkX.x = -7; walkZ.x = 22; walkX.v = walkZ.v = 0;
      digits.fill(null);
      write(); settle();
    }
    if (m === 'back') msg.textContent = '';
    walkX.to = m === 'back' || m === 'done' ? 0 : m === 'user' ? -3.4 : -2.2;
    walkZ.to = m === 'back' || m === 'done' ? -16 : 4.5;
    figure.to = m === 'done' ? 0 : 1;
    gap.to = m === 'back' || m === 'done' ? 2.7 : 0;
    if (m === 'back') jolt.v = 30;
    nudge();
    poke();
  }

  const nudge = (): void => { hint.classList.toggle('is-on', !tried && !right() && (mode === 'ask' || mode === 'user')); };

  /** digits → 输入框；中间没填的位写成占位符，末尾的省略 */
  function write(): void {
    const n = digits.findLastIndex(d => d !== null) + 1;
    input.value = digits.slice(0, n).map(d => d ?? HOLE).join('');
  }
  /** digits → 环的去处：走近的一侧；手里抓着的那道环听手的 */
  function settle(): void {
    turn.forEach((s, i) => { if (held?.ring !== i) s.to = s.x + near((digits[i] ?? IDLE[i]!) - s.x); });
    const wrong = digits.findIndex((d, i) => d !== null && d !== code[i]);
    msg.textContent = right() ? '六环对齐了，点「交还」。' : wrong >= 0 ? `第 ${wrong + 1} 位不对，光被这一环挡住了。` : '';
    btn.classList.toggle('is-ready', right());
    nudge();
    poke();
  }
  function giveBack(): void {
    if (right()) { go('back'); return; }
    const left = digits.filter(d => d === null).length;
    if (left) msg.textContent = `还差 ${left} 位，验证码在手机通知里。`;
    input.focus({ preventScroll: true });
  }
  btn.addEventListener('click', () => (mode === 'user' ? giveBack() : go('user')));
  // 先拨了后面的环时，键入的数字补进第一个空位
  input.addEventListener('beforeinput', e => {
    const i = digits.indexOf(null);
    if (!/^\d$/.test(e.data ?? '') || i < 0 || !digits.slice(i).some(d => d !== null)) return;
    e.preventDefault();
    digits[i] = Number(e.data);
    write(); settle();
  });
  input.addEventListener('input', () => {
    const typed = input.value.replace(/[^\d_]/g, '').slice(0, code.length);
    digits.forEach((_, i) => { digits[i] = /\d/.test(typed[i] ?? '') ? Number(typed[i]) : null; });
    if (/[^\d_ ]/.test(input.value) || input.value.replace(/ /g, '').length > code.length) write();
    settle();
  });
  $('form', el).addEventListener('submit', e => { e.preventDefault(); if (mode === 'user') giveBack(); });
  again.addEventListener('click', () => { go('agent'); btn.focus({ preventScroll: true }); });

  /* ---------- 直接上手拨环 ---------- */
  const find = (x: number, y: number): number | null =>
    seenAt && mode !== 'back' && mode !== 'done' ? lock.ringAt(seenAt.shot.lens, seenAt.view, x, y) : null;
  const angleAt = (x: number, y: number, r: number): number => lock.onRing(seenAt!.shot.lens, seenAt!.view, x, y, r).angle;
  /** 动了手就算接管；不抢焦点，免得手机弹出键盘 */
  function take(): void {
    tried = true;
    nudge();
    if (mode !== 'user') go('user', false);
  }
  // 手指落在 touch-action: pan-y 的地方时，竖着起手是翻页：浏览器收走手势之前仍会送来几次移动，不能算拨环
  let swipe = false;
  dial.addEventListener('pointerdown', e => { swipe = e.pointerType === 'touch' && e.target === dial; });
  reach('takeover', {
    over: at => { hot = at && find(at.x, at.y); return hot !== null; },
    grab: at => {
      const r = find(at.x, at.y);
      if (r === null) return false;
      held = { ring: r, angle: angleAt(at.x, at.y, r), ...at, live: !swipe };
      return true;
    },
    drag: at => {
      if (!held) return;
      if (!held.live && Math.abs(at.y - held.y) >= Math.abs(at.x - held.x)) { held = null; return; }
      held.live = true;
      take();
      const a = angleAt(at.x, at.y, held.ring), s = turn[held.ring]!;
      s.to -= near(a - held.angle, 2 * Math.PI) / STEP;       // 顺时针拨，读数变小
      held.angle = a;
      const d = mod(Math.round(s.to), 10);
      if (digits[held.ring] !== d) { digits[held.ring] = d; write(); settle(); }
    },
    drop: (_, moved) => {
      if (!held) return;
      const { ring: r, angle } = held;
      held = null; hot = null;
      if (!moved) {
        // 点一下：被点到的数字转到读数线上
        take();
        digits[r] = mod(Math.round(turn[r]!.x + (angle + Math.PI / 2) / STEP), 10);
        write();
      }
      settle();
    },
  });

  const aim = (target: HTMLElement, dx = 0.5): void => {
    const a = target.getBoundingClientRect(), b = screen.getBoundingClientRect();
    if (b.width) { cx.to = (a.left + a.width * dx - b.left) / b.width; cy.to = (a.top + a.height * 0.55 - b.top) / b.height; }
  };
  go('agent');
  return {
    section: 'takeover',
    shot: (p, aspect) => {
      const s = lock.shot(p, aspect), shiver = still.matches ? 0 : probe.x * 0.09;
      turn.forEach((r, i) => {
        // 棘爪：在刻度附近走得慢，两格之间一下带过去
        const x = r.x - 0.11 * Math.sin(2 * Math.PI * r.x) + shiver * Math.sin(t * 8 - i * 0.9);
        ring.set([x, code[i]!, clamp(1.25 - Math.abs(near(x - code[i]!)) / 0.1), touch[i]!.x], i * 4);
      });
      s.lens.shift![1] += 0.0022 * jolt.x;
      s.values = { ...s.values, ring, gap: gap.x, seam: seam.x, agent: [walkX.x, -9, walkZ.x, figure.x], mood: [rim.x, lamp.x, glow.x * (aspect < 1 ? 0.75 : 1), clamp(gap.x / 2.7)] };
      return s;
    },
    post: p => { const base = lock.post(p); return { ...base, bloom: base.bloom! + 0.06 * clamp(gap.x / 2.7) }; },
    place: (shot, view, seen) => {
      seenAt = { shot, view };
      const c = toScreen(shot.lens, view, [0, 0, lock.GEO[3]]), top = stage.getBoundingClientRect().top;
      dial.hidden = !c || seen < 0.5;
      if (!c || dial.hidden) return;
      const d = 2 * lock.GEO[0] * c.scale;
      dial.style.width = dial.style.height = `${d.toFixed(1)}px`;
      dial.style.transform = `translate(${(c.x - d / 2).toFixed(1)}px,${(c.y - d / 2 - top).toFixed(1)}px)`;
    },
    frame: f => {
      turn.forEach((s, i) => { s.step(f.dt); touch[i]!.to = (held?.ring ?? hot) === i ? 1 : 0; touch[i]!.step(f.dt); });
      turn.forEach((s, i) => {
        const home = Math.abs(s.x - s.to) < 0.05;
        // 咬合的一下：整扇门一沉；对的那位，光也跟着一亮
        if (home && !seated[i] && digits[i] !== null) { jolt.v += 14; if (digits[i] === code[i]) glow.v += 5; }
        seated[i] = home;
      });
      seam.to = right() && seated.every(Boolean) ? 1 : 0;
      for (const s of [rim, lamp, glow, gap, seam, jolt, probe, walkX, walkZ, figure]) s.step(f.dt);
      if (f.seen < 0.35) return;
      t += f.dt;
      probe.to = mode === 'agent' && t > 2.4 ? 1 : 0;
      if (probe.x > 0.01) poke();
      if (mode === 'agent') {
        aim(t < 2.4 ? user : input, 0.3);
        user.value = NAME.slice(0, Math.max(0, Math.floor((t - 0.9) * 11)));
        if (t > 3.6) go('ask');
      } else if (mode === 'back') {
        aim(login);
        if (t > 2.4) go('done');
      }
      cx.step(f.dt); cy.step(f.dt);
      cursor.style.transform = `translate(${(cx.x * screen.clientWidth).toFixed(1)}px,${(cy.x * screen.clientHeight).toFixed(1)}px)`;
      cursor.style.opacity = mode === 'user' || mode === 'done' ? '0' : '1';
    },
  };
}
